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
 * A configured Gemini key selects Gemini. Otherwise the Anthropic SDK uses
 * its configured model and retries transient errors before the caller falls back.
 */

export class AiError extends Error {}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: env.anthropicKey, maxRetries: 3 });
  return client;
}

/** True when a hosted provider is configured. */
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
  /** Checked after each round of tool calls: true ends the loop there, without asking the model to reply again. */
  stopWhen?: () => boolean;
  /** Gemini only: extra attempts after a rate limit, a server error or a dropped connection. Default 0. */
  retries?: number;
  /** Gemini only: the longest wait before a retry. Lower it where a person is waiting for the reply. Default 20 s. */
  maxRetryWaitMs?: number;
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

type GeminiPart = {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
};

type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };

function geminiUserParts(user: ToolLoopOptions["user"]): GeminiPart[] {
  if (typeof user === "string") return [{ text: user }];
  return user.map((part) => {
    if (part.type === "text") return { text: part.text };
    if ((part.type === "image" || part.type === "document") && part.source.type === "base64") {
      return { inlineData: { mimeType: part.source.media_type, data: part.source.data } };
    }
    throw new AiError("Gemini received an unsupported input block");
  });
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_RETRY_WAIT_MS = 20_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Google's suggested wait from a 429 body (RetryInfo "16s"), or null. */
function retryDelayMs(body: unknown): number | null {
  const details = (body as { error?: { details?: Array<{ retryDelay?: unknown }> } })?.error?.details ?? [];
  for (const d of details) {
    const m = typeof d.retryDelay === "string" ? /^(\d+(?:\.\d+)?)s$/.exec(d.retryDelay) : null;
    if (m) return Math.ceil(Number(m[1]) * 1000);
  }
  return null;
}

/**
 * One generateContent call, retried on rate limits, server errors and dropped
 * connections. A wait Google asks for beyond MAX_RETRY_WAIT_MS (a daily quota)
 * is not retried. Each attempt has its own 30 s timeout.
 */
async function geminiRequest(url: string, body: string, retries: number, maxWait = MAX_RETRY_WAIT_MS): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let wait = 1000 * 2 ** attempt;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.geminiKey },
        body,
        signal: AbortSignal.timeout(30_000),
        redirect: "error",
      });
      if (res.ok || !RETRYABLE_STATUS.has(res.status) || attempt >= retries) return res;
      const asked = res.status === 429 ? retryDelayMs(await res.json().catch(() => null)) : null;
      if (asked !== null) {
        if (asked > maxWait) return new Response(null, { status: res.status });
        wait = asked + 500;
      }
    } catch (err) {
      if (attempt >= retries) throw new AiError(`Gemini request failed (${err instanceof Error ? err.name : "network error"})`);
    }
    await sleep(Math.min(wait, maxWait));
  }
}

async function runGeminiToolLoop(opts: ToolLoopOptions): Promise<ToolLoopResult> {
  const contents: GeminiContent[] = [{ role: "user", parts: geminiUserParts(opts.user) }];
  const functionDeclarations = (opts.tools ?? []).map((tool) => ({
    name: tool.name,
    description: tool.description,
    parametersJsonSchema: tool.input_schema,
  }));
  const handlers = opts.handlers ?? {};
  const maxTurns = opts.maxTurns ?? 6;
  const model = encodeURIComponent(env.geminiModel);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  let toolCalls = 0;

  for (let turn = 1; turn <= maxTurns; turn++) {
    const res = await geminiRequest(
      url,
      JSON.stringify({
        systemInstruction: { parts: [{ text: opts.system }] },
        contents,
        generationConfig: { maxOutputTokens: opts.maxTokens ?? 16000 },
        ...(functionDeclarations.length > 0 ? { tools: [{ functionDeclarations }] } : {}),
      }),
      opts.retries ?? 0,
      opts.maxRetryWaitMs,
    );
    if (!res.ok) throw new AiError(`Gemini request failed (HTTP ${res.status})`);

    const body: { candidates?: { finishReason?: string; content?: GeminiContent }[] } = await res.json();
    const candidate = body.candidates?.[0];
    const parts = candidate?.content?.parts;
    if (!parts?.length || (candidate?.finishReason && candidate.finishReason !== "STOP")) {
      // The reason (MAX_TOKENS, SAFETY, MALFORMED_FUNCTION_CALL...) is a fixed enum name, safe to log.
      const reason = /^[A-Z_]{1,40}$/.test(candidate?.finishReason ?? "") ? candidate?.finishReason : "no content";
      throw new AiError(`Gemini did not complete its response (${reason})`);
    }
    const calls = parts.flatMap((part) => part.functionCall ? [part.functionCall] : []);
    if (calls.length === 0) {
      const text = parts.filter((part) => !part.thought).map((part) => part.text ?? "").join("").trim();
      return { text, turns: turn, toolCalls };
    }

    // Keep the original parts, including Google's thought signatures, for the next turn.
    contents.push({ role: "model", parts });
    const results: GeminiPart[] = [];
    for (const call of calls) {
      toolCalls += 1;
      const handler = Object.hasOwn(handlers, call.name) ? handlers[call.name] : undefined;
      let response: Record<string, unknown>;
      try {
        if (!handler) throw new AiError("Unknown tool");
        response = { output: JSON.parse(await handler(call.args ?? {})) };
      } catch {
        response = { error: "Tool call failed. Check the tool name and arguments." };
      }
      results.push({ functionResponse: { name: call.name, id: call.id, response } });
    }
    contents.push({ role: "user", parts: results });
    if (opts.stopWhen?.()) return { text: "", turns: turn, toolCalls };
  }
  throw new AiError(`Gemini did not finish within ${maxTurns} turns`);
}

/**
 * Manual Anthropic tool-use loop with tool_choice auto. stop_reason is checked before any
 * content is read. All tool_results for one assistant turn go back in ONE user
 * message. Throws AiError on refusal, truncation or running out of turns, and
 * lets SDK errors (after the 3 retries) propagate; callers treat any throw as
 * "fall back to rules".
 */
export async function runToolLoop(opts: ToolLoopOptions): Promise<ToolLoopResult> {
  if (!modes.ai) throw new AiError("AI mode is not configured");
  if (env.geminiKey) return runGeminiToolLoop(opts);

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
    if (opts.stopWhen?.()) return { text: textOf(res.content), turns: turn, toolCalls };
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
