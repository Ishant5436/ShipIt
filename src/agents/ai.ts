import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { agentActor, audit, type AgentName } from "@/lib/audit";
import { env, modes } from "@/lib/env";

/**
 * Shared model plumbing for the four agents (imported by auditor.ts,
 * coordinator.ts, risk.ts and ask.ts). Nothing here decides business
 * outcomes: callers use the model for extraction and wording only and fall
 * back to the rules in rules.ts / lib/health.ts when it is unavailable.
 *
 * The model id comes only from env.aiModel (ANTHROPIC_MODEL). The SDK client
 * retries 3 times on transient errors; after that the call throws and the
 * caller falls back (SRS guardrail).
 */

export class AiError extends Error {}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: env.anthropicKey, maxRetries: 3 });
  return client;
}

/** True when both ANTHROPIC_API_KEY and ANTHROPIC_MODEL are set. */
export const aiAvailable = (): boolean => modes.ai;

export const errorText = (err: unknown): string => {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.slice(0, 400);
};

/** Handlers receive raw model output, validate it with zod, run, and return a JSON string. */
export type ToolHandler = (input: unknown) => Promise<string>;

export type ToolSpec<S extends z.ZodType> = {
  name: string;
  description: string;
  /** JSON Schema properties. Strict tools need additionalProperties false on every object. */
  properties: Record<string, unknown>;
  required: string[];
  schema: S;
  run: (input: z.output<S>) => Promise<unknown> | unknown;
};

/** Builds a strict tool definition and its zod-validating handler from one spec. */
export function defineTool<S extends z.ZodType>(spec: ToolSpec<S>): { tool: Anthropic.Tool; handler: ToolHandler } {
  const tool: Anthropic.Tool = {
    name: spec.name,
    description: spec.description,
    strict: true,
    input_schema: {
      type: "object",
      properties: spec.properties,
      required: spec.required,
      additionalProperties: false,
    },
  };
  const handler: ToolHandler = async (input) => {
    const parsed = spec.schema.safeParse(input);
    if (!parsed.success) {
      const why = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
      throw new Error(`Invalid input for ${spec.name}: ${why}`);
    }
    const out = await spec.run(parsed.data);
    return JSON.stringify(out ?? { ok: true });
  };
  return { tool, handler };
}

/** Collects several defineTool results into the two arguments runToolLoop wants. */
export function toolkit(...defs: Array<{ tool: Anthropic.Tool; handler: ToolHandler }>) {
  const tools = defs.map((d) => d.tool);
  const handlers: Record<string, ToolHandler> = {};
  for (const d of defs) handlers[d.tool.name] = d.handler;
  return { tools, handlers };
}

export type ToolLoopOptions = {
  system: string;
  user: string | Anthropic.ContentBlockParam[];
  tools?: Anthropic.Tool[];
  handlers?: Record<string, ToolHandler>;
  maxTurns?: number;
  maxTokens?: number;
};

export type ToolLoopResult = { text: string; turns: number; toolCalls: number };

const textOf = (content: Anthropic.ContentBlock[]): string =>
  content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();

async function runOneTool(use: Anthropic.ToolUseBlock, handlers: Record<string, ToolHandler>): Promise<Anthropic.ToolResultBlockParam> {
  const handler = handlers[use.name];
  if (!handler) {
    return { type: "tool_result", tool_use_id: use.id, is_error: true, content: `Unknown tool: ${use.name}` };
  }
  try {
    return { type: "tool_result", tool_use_id: use.id, content: await handler(use.input) };
  } catch (err) {
    return { type: "tool_result", tool_use_id: use.id, is_error: true, content: errorText(err) };
  }
}

/**
 * Manual tool-use loop with tool_choice auto. stop_reason is checked before any
 * content is read. All tool_results for one assistant turn go back in ONE user
 * message. Throws AiError on refusal, truncation or running out of turns, and
 * lets SDK errors (after the 3 retries) propagate; callers treat any throw as
 * "fall back to rules".
 */
export async function runToolLoop(opts: ToolLoopOptions): Promise<ToolLoopResult> {
  if (!modes.ai) throw new AiError("AI mode is not configured");
  const tools = opts.tools ?? [];
  const handlers = opts.handlers ?? {};
  const maxTurns = opts.maxTurns ?? 6;
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: opts.user }];
  let toolCalls = 0;

  for (let turn = 1; turn <= maxTurns; turn++) {
    const res = await getClient().messages.create({
      model: env.aiModel,
      max_tokens: opts.maxTokens ?? 16000,
      system: opts.system,
      messages,
      ...(tools.length > 0 ? { tools, tool_choice: { type: "auto" as const } } : {}),
    });

    if (res.stop_reason === "refusal") throw new AiError("The model declined this request");
    if (res.stop_reason === "max_tokens") throw new AiError("The model reply was cut off at the token limit");
    if (res.stop_reason === "model_context_window_exceeded") throw new AiError("The request exceeded the model context window");
    if (res.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: res.content });
      continue;
    }

    const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || uses.length === 0) {
      return { text: textOf(res.content), turns: turn, toolCalls };
    }

    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const use of uses) {
      toolCalls += 1;
      results.push(await runOneTool(use, handlers));
    }
    messages.push({ role: "user", content: results });
  }
  throw new AiError(`The model did not finish within ${maxTurns} turns`);
}

/**
 * Logs a failure and records the audit action "agent.error". Never throws:
 * an audit failure on the error path is only logged.
 */
export async function reportAgentError(shipmentId: string | null, agent: AgentName, where: string, err: unknown): Promise<void> {
  const message = errorText(err);
  console.error(`[agents/${agent}] ${where} failed: ${message}`);
  try {
    await audit(shipmentId, agentActor(agent), "agent.error", { where, message });
  } catch (auditErr) {
    console.error(`[agents/${agent}] could not record agent.error: ${errorText(auditErr)}`);
  }
}

/**
 * Runs a model-backed step. Returns null when AI mode is off or the step
 * failed (the failure is logged and audited), so the caller can use its rule.
 */
export async function tryAi<T>(shipmentId: string, agent: AgentName, where: string, fn: () => Promise<T>): Promise<T | null> {
  if (!modes.ai) return null;
  try {
    return await fn();
  } catch (err) {
    await reportAgentError(shipmentId, agent, where, err);
    return null;
  }
}

/** One plain line of model text: collapsed whitespace, no wrapping quotes, capped length. */
export function oneLine(text: string, max = 300): string {
  const t = text.replace(/\s+/g, " ").trim().replace(/^["'`]+|["'`]+$/g, "").trim();
  return t.length > max ? `${t.slice(0, max - 3).trimEnd()}...` : t;
}

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** JSON Schema helper: a value that may also be null (strict tools list every property as required). */
export const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
