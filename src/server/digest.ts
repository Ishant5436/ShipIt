import { cols } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import type { Role, User } from "@/lib/types";
import { inboxFor } from "./inbox";
import { publicBaseUrl } from "@/lib/public-url";

/**
 * Daily digest: one email per person with their next steps across active
 * shipments (the same nextActions as the dashboard inbox, already scrubbed for
 * their role) and how many notifications they have not read. People with
 * nothing to do get no email.
 */
export async function buildDigest(user: User): Promise<{ subject: string; text: string } | null> {
  const c = await cols();
  const members = await c.members.find({ userId: user._id }).toArray();
  const roleBy = new Map<string, Role>(members.map((m) => [m.shipmentId, m.role]));
  const shipments = await c.shipments
    .find(user.role === "admin" ? { status: "active" } : { _id: { $in: [...roleBy.keys()] }, status: "active" }, { projection: { code: 1, title: 1 } })
    .toArray();
  const items = await inboxFor(shipments.map((s) => ({ id: s._id, code: s.code, title: s.title, role: roleBy.get(s._id) ?? "admin" })), user._id);
  const unread = await c.notifications.countDocuments({ userId: user._id, readAt: null });
  if (items.length === 0 && unread === 0) return null;

  const first = user.name.split(" ")[0] ?? user.name;
  const lines = items.map((a) => `- [${a.code}]${a.urgent ? " NOW:" : ""} ${a.title}. ${a.detail}`);
  const text = [
    `Good morning ${first},`,
    "",
    items.length ? `Your next steps on ShipIt (${items.length}):` : "Nothing is waiting on you today.",
    ...lines,
    "",
    unread ? `You have ${unread} unread notification${unread === 1 ? "" : "s"}.` : "",
    `Open ShipIt: ${publicBaseUrl()}/dashboard`,
    "",
    "You get this email because you are on an active ShipIt shipment.",
  ]
    .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
    .join("\n");
  const urgent = items.filter((a) => a.urgent).length;
  return { subject: `ShipIt: ${urgent ? `${urgent} urgent, ` : ""}${items.length} next step${items.length === 1 ? "" : "s"}`, text };
}

export async function sendDigests(): Promise<{ users: number; sent: number; failed: number; local: number }> {
  const c = await cols();
  const users = await c.users.find({}).toArray();
  let sent = 0;
  let failed = 0;
  let local = 0;
  for (const u of users) {
    const d = await buildDigest(u);
    if (!d) continue;
    const delivery = await sendEmail({ to: u.email, subject: d.subject, text: d.text });
    if (delivery.provider === "outbox") local += 1;
    else if (delivery.status === "sent") sent += 1;
    else failed += 1;
  }
  return { users: users.length, sent, failed, local };
}
