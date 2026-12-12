import { cols, newId } from "./db";
import { scrubForRole } from "./access";
import { publish } from "./realtime";
import type { Notification, Role } from "./types";

/**
 * In-app notifications (the bell). Rules:
 * - recipients are members of the shipment, picked by role and/or user id
 * - the actor is never notified about their own action
 * - each copy is redacted for the RECIPIENT's role (NFR-07), not the actor's
 * - a failure here is logged and never fails the write that caused it
 * Live updates go to a per-user realtime channel, "user:<id>".
 */
export type NotifyInput = {
  kind: Notification["kind"];
  title: string;
  body: string;
  href?: string;
};

export const userChannel = (userId: string) => `user:${userId}`;

export async function notifyMembers(
  shipmentId: string,
  to: { roles?: Role[]; userIds?: string[] },
  n: NotifyInput,
  exceptUserId?: string | null,
): Promise<number> {
  try {
    const c = await cols();
    const [shipment, members] = await Promise.all([
      c.shipments.findOne({ _id: shipmentId }, { projection: { invoiceValue: 1, freightRate: 1 } }),
      c.members.find({ shipmentId }).toArray(),
    ]);
    if (!shipment) return 0;
    const wanted = members.filter(
      (m) => m.userId !== exceptUserId && ((to.roles?.includes(m.role) ?? false) || (to.userIds?.includes(m.userId) ?? false)),
    );
    const seen = new Set<string>();
    const docs: Notification[] = [];
    const now = new Date();
    for (const m of wanted) {
      if (seen.has(m.userId)) continue;
      seen.add(m.userId);
      docs.push({
        _id: newId(),
        userId: m.userId,
        shipmentId,
        kind: n.kind,
        title: scrubForRole(n.title, shipment, m.role).slice(0, 200),
        body: scrubForRole(n.body, shipment, m.role).slice(0, 600),
        href: n.href ?? `/s/${shipmentId}`,
        readAt: null,
        createdAt: now,
      });
    }
    if (docs.length === 0) return 0;
    await c.notifications.insertMany(docs);
    await Promise.all(docs.map((d) => publish(userChannel(d.userId), "notification", d._id)));
    return docs.length;
  } catch (err) {
    console.error("notify failed", err);
    return 0;
  }
}

/**
 * @mentions in chat: "@Ravi" or "@ravi.kumar" matches a member's first name
 * or full name (dots/underscores as spaces). Only members of this shipment.
 */
export async function notifyMentions(shipmentId: string, authorId: string, authorName: string, body: string): Promise<number> {
  const tokens = [...body.matchAll(/@([A-Za-z][A-Za-z._-]{1,40})/g)].map((m) => m[1].toLowerCase().replace(/[._-]+/g, " "));
  if (tokens.length === 0) return 0;
  const c = await cols();
  const members = await c.members.find({ shipmentId }).toArray();
  const users = await c.users.find({ _id: { $in: members.map((m) => m.userId) } }, { projection: { name: 1 } }).toArray();
  const ids = users
    .filter((u) => {
      const full = u.name.toLowerCase();
      const first = full.split(/\s+/)[0] ?? "";
      return tokens.some((t) => t === first || t === full);
    })
    .map((u) => u._id);
  if (ids.length === 0) return 0;
  return notifyMembers(shipmentId, { userIds: ids }, { kind: "mention", title: `${authorName} mentioned you`, body: body.slice(0, 300) }, authorId);
}
