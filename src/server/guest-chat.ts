import { scrubRestricted } from "@/lib/access";
import { cols } from "@/lib/db";
import type { ChatAccess } from "@/lib/room-codes";
import { ROLES, type Shipment } from "@/lib/types";

/**
 * What a chat-only guest receives: the room's name and route, who is in it,
 * and the messages. No documents, tasks, milestones, quotes or money values:
 * invoice value and freight rate are scrubbed from every message body.
 */
export async function getGuestChat(access: ChatAccess) {
  const c = await cols();
  const s: Shipment = access.shipment;
  const shipmentId = s._id;
  const [memberRows, guestRows, messageRows, versionRows] = await Promise.all([
    c.members.find({ shipmentId }).toArray(),
    c.guests.find({ shipmentId, removedAt: null }).toArray(),
    c.messages.find({ shipmentId }).sort({ createdAt: -1 }).limit(100).toArray(),
    c.versions.find({ shipmentId }, { projection: { "extracted_fields.invoice_value": 1 } }).toArray(),
  ]);
  const ids = [...memberRows.map((m) => m.userId), ...guestRows.map((g) => g.userId)];
  const users = new Map((await c.users.find({ _id: { $in: ids } }, { projection: { name: 1, org: 1 } }).toArray()).map((u) => [u._id, u]));

  const hidden = [s.invoiceValue, s.freightRate, ...versionRows.map((v) => v.extracted_fields?.invoice_value ?? null)].filter(
    (v): v is number => typeof v === "number" && Math.abs(v) >= 100,
  );
  const scrub = (text: string) => (hidden.length ? scrubRestricted(text, hidden) : text);

  return {
    serverNow: new Date().toISOString(),
    access: access.kind,
    me: { id: access.user._id, name: access.user.name },
    shipment: { id: s._id, code: s.code, title: s.title, origin: s.origin, destination: s.destination, mode: s.mode, status: s.status },
    people: [
      ...memberRows
        .map((m) => ({ name: users.get(m.userId)?.name ?? "Unknown", org: users.get(m.userId)?.org ?? "", role: m.role as string }))
        .sort((a, b) => ROLES.indexOf(a.role as never) - ROLES.indexOf(b.role as never)),
      ...guestRows.map((g) => ({ name: users.get(g.userId)?.name ?? "Guest", org: users.get(g.userId)?.org ?? "", role: "guest" })),
    ],
    messages: messageRows.reverse().map((m) => ({
      id: m._id,
      type: m.author.type,
      authorId: m.author.id,
      name: m.author.name,
      role: m.author.role,
      body: scrub(m.body),
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export type GuestChatData = Awaited<ReturnType<typeof getGuestChat>>;
