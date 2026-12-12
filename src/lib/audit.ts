import { cols, newId } from "./db";
import type { Actor, AuditEvent } from "./types";

/**
 * Append-only audit trail (FR-20, NFR-09). This module only ever inserts;
 * there is deliberately no update or delete helper for audit_events.
 */
export async function audit(
  shipmentId: string | null,
  actor: Actor,
  action: string,
  detail: Record<string, unknown> = {},
): Promise<AuditEvent> {
  const { audit: col } = await cols();
  const ev: AuditEvent = { _id: newId(), shipmentId, actor, action, detail, at: new Date() };
  await col.insertOne(ev);
  return ev;
}

export const systemActor: Actor = { type: "system", id: "system", name: "ShipIt" };

const AGENT_NAMES = {
  coordinator: "Coordinator agent",
  auditor: "Document Auditor",
  risk: "Risk agent",
  ask: "Ask ShipIt",
  gemini: "Gemini",
} as const;
export type AgentName = keyof typeof AGENT_NAMES;

export const agentActor = (name: AgentName): Actor => ({
  type: "agent",
  id: `agent:${name}`,
  name: AGENT_NAMES[name],
});
