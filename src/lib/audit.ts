import { enqueueWebhook } from "./webhook";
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
  eventId?: string,
): Promise<AuditEvent> {
  const { audit: col } = await cols();
  const ev: AuditEvent = { _id: eventId ?? newId(), shipmentId, actor, action, detail, at: new Date() };
  if (eventId) {
    const result = await col.updateOne({ _id: eventId }, { $setOnInsert: ev }, { upsert: true });
    if (!result.upsertedCount) return (await col.findOne({ _id: eventId }))!;
  } else {
    await col.insertOne(ev);
  }
  await enqueueWebhook(ev);
  return ev;
}

export const systemActor: Actor = { type: "system", id: "system", name: "ShipIt" };

const AGENT_NAMES = {
  coordinator: "Coordinator agent",
  auditor: "Document Auditor",
  risk: "Risk agent",
  ask: "Ask ShipIt",
  gemini: "Gemini",
  matcher: "Partner matcher",
} as const;
export type AgentName = keyof typeof AGENT_NAMES;

export const agentActor = (name: AgentName): Actor => ({
  type: "agent",
  id: `agent:${name}`,
  name: AGENT_NAMES[name],
});
