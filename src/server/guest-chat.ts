import { makeScrubber } from "@/lib/access";
import { cols } from "@/lib/db";
import type { ChatAccess } from "@/lib/room-codes";
import { DOC_LABEL, ROLES, type Shipment } from "@/lib/types";

/**
 * What a chat-only guest receives: the room's name and route, who is in it,
 * messages and the same checklist and blocker counts as shared chat commands.
 * No file identifiers, extracted fields, issue details, quotes or money values:
 * invoice value and freight rate are scrubbed from every message body.
 */
export function guestRevision(access: ChatAccess) {
  const { shipment, user, kind } = access;
  return [shipment.roomRevision ?? shipment.updatedAt.getTime(), user._id, kind].join(".");
}

export async function getGuestChat(access: ChatAccess) {
  const c = await cols();
  const s: Shipment = access.shipment;
  const shipmentId = s._id;
  const [memberRows, guestRows, messageRows, versionRows, documents, [counts]] = await Promise.all([
    c.members.find({ shipmentId }).toArray(),
    c.guests.find({ shipmentId, removedAt: null }).toArray(),
    c.messages.find({ shipmentId }).sort({ createdAt: -1 }).limit(100).toArray(),
    c.versions.find({ shipmentId }, { projection: { documentId: 1, version: 1, "approval.status": 1, "extracted_fields.invoice_value": 1 } }).toArray(),
    c.documents.find({ shipmentId }, { projection: { type: 1, currentVersion: 1 } }).toArray(),
    c.issues.aggregate<{ mismatches: number; high: number; open: number }>([
      { $match: { shipmentId, status: "open" } },
      { $group: {
        _id: null,
        mismatches: { $sum: { $cond: [{ $eq: ["$kind", "document_mismatch"] }, 1, 0] } },
        high: { $sum: { $cond: [{ $eq: ["$severity", "high"] }, 1, 0] } },
        open: { $sum: 1 },
      } },
      { $project: { _id: 0 } },
    ]).toArray(),
  ]);
  const ids = [...memberRows.map((m) => m.userId), ...guestRows.map((g) => g.userId)];
  const users = new Map((await c.users.find({ _id: { $in: ids } }, { projection: { name: 1, org: 1 } }).toArray()).map((u) => [u._id, u]));

  const current = new Map(documents.map(d => [d._id, d.currentVersion]));
  const approvals = new Map<string, string>();
  const amounts = [s.invoiceValue, s.freightRate];
  for (const v of versionRows) {
    if (current.get(v.documentId) === v.version) approvals.set(v.documentId, v.approval?.status ?? "unknown");
    amounts.push(v.extracted_fields?.invoice_value ?? null);
  }
  const hidden = amounts.filter(
    (v): v is number => typeof v === "number" && Math.abs(v) >= 100,
  );
  const scrub = makeScrubber(hidden);

  return {
    revision: guestRevision(access),
    serverNow: new Date().toISOString(),
    access: access.kind,
    accessRequested: !!guestRows.find(g => g.userId === access.user._id)?.accessRequestedAt,
    checklist: documents.map(doc => ({
      label: DOC_LABEL[doc.type], version: doc.currentVersion,
      approval: approvals.get(doc._id) ?? "unknown",
    })),
    checks: counts ?? { mismatches: 0, high: 0, open: 0 },
    me: { id: access.user._id, name: access.user.name },
    shipment: { id: s._id, code: s.code, title: s.title, origin: s.origin, destination: s.destination, mode: s.mode, status: s.status },
    people: [
      ...memberRows
        .map((m) => ({ name: users.get(m.userId)?.name ?? "Unknown", org: users.get(m.userId)?.org ?? "", role: m.role as string }))
        .sort((a, b) => ROLES.indexOf(a.role as never) - ROLES.indexOf(b.role as never)),
      ...guestRows.filter(g => !memberRows.some(m => m.userId === g.userId)).map((g) => ({ name: users.get(g.userId)?.name ?? "Guest", org: users.get(g.userId)?.org ?? "", role: "guest" })),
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
