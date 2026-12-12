import { randomInt } from "node:crypto";
import { audit } from "./audit";
import { cols, newId } from "./db";
import { HttpError, requireMember, requireUser, type MemberContext } from "./access";
import { publish } from "./realtime";
import { rateLimit } from "./security";
import type { RoomCode, Shipment, User } from "./types";
import type { Session } from "./session";

/**
 * Share codes: anyone signed in who enters a shipment's live code joins its
 * chat as a guest. Guests are never shipment members, so every route guarded
 * by requireMember() (documents, tasks, milestones, money values) stays closed
 * to them; only the chat routes accept requireChatAccess().
 *
 * Codes are 6 characters from a 31-letter alphabet without look-alikes
 * (0/O, 1/I/L): about 887 million combinations. Join attempts are rate limited
 * per user and per IP, so guessing a live code is not practical.
 */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 6;
export const CODE_TTL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export function generateCode(): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

/** Accepts "k7q-4mx", "K7Q 4MX" and similar; returns the canonical code or null. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 32) return null;
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}

/** "K7Q4MX" -> "K7Q-4MX" for display. */
export const formatCode = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`;

export function isLive(code: Pick<RoomCode, "expiresAt" | "revokedAt">, now = new Date()): boolean {
  return code.revokedAt === null && code.expiresAt > now;
}

/** The shipment's current live code, if any. */
export async function liveCode(shipmentId: string, now = new Date()): Promise<RoomCode | null> {
  const c = await cols();
  return c.roomCodes.findOne({ shipmentId, revokedAt: null, expiresAt: { $gt: now } }, { sort: { createdAt: -1 } });
}

const userActor = (u: User) => ({ type: "user" as const, id: u._id, name: u.name });

/** Exporter/admin: issue a new code (the old one stops working). */
export async function rotateShareCode(ctx: MemberContext, now = new Date()): Promise<RoomCode> {
  const c = await cols();
  await c.roomCodes.updateMany({ shipmentId: ctx.shipment._id, revokedAt: null }, { $set: { revokedAt: now } });
  for (let attempt = 0; attempt < 5; attempt++) {
    const doc: RoomCode = {
      _id: newId(),
      shipmentId: ctx.shipment._id,
      code: generateCode(),
      createdBy: ctx.user._id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + CODE_TTL_DAYS * DAY_MS),
      revokedAt: null,
      uses: 0,
    };
    try {
      await c.roomCodes.insertOne(doc);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) continue; // code already taken somewhere: draw again
      throw err;
    }
    await audit(ctx.shipment._id, userActor(ctx.user), "share_code.created", { expiresAt: doc.expiresAt.toISOString() });
    await publish(ctx.shipment._id, "share_code.created");
    return doc;
  }
  throw new HttpError(503, "Could not create a code, try again");
}

/** Exporter/admin: turn sharing off. Existing guests keep access until removed. */
export async function revokeShareCode(ctx: MemberContext, now = new Date()): Promise<void> {
  const c = await cols();
  const res = await c.roomCodes.updateMany({ shipmentId: ctx.shipment._id, revokedAt: null }, { $set: { revokedAt: now } });
  if (res.modifiedCount > 0) {
    await audit(ctx.shipment._id, userActor(ctx.user), "share_code.revoked");
    await publish(ctx.shipment._id, "share_code.revoked");
  }
}

export type JoinResult = { shipmentId: string; as: "member" | "guest"; alreadyJoined: boolean };

/**
 * Join a room with a code. Signed-in, full sessions only (a magic-link session
 * is pinned to one shipment). Members are just sent to their room.
 */
export async function joinWithCode(user: User, session: Session, rawCode: unknown, ip: string, now = new Date()): Promise<JoinResult> {
  if (session.sid) throw new HttpError(403, "Sign in with your password to join other rooms");
  const [byUser, byIp] = await Promise.all([
    rateLimit(`join:user:${user._id}`, 10, 15 * 60, now),
    rateLimit(`join:ip:${ip}`, 30, 15 * 60, now),
  ]);
  if (!byUser.ok || !byIp.ok) {
    throw new HttpError(429, `Too many attempts. Try again in ${Math.ceil(Math.max(byUser.retryAfterSec, byIp.retryAfterSec) / 60)} minutes.`);
  }

  const code = normalizeCode(rawCode);
  const c = await cols();
  const found = code ? await c.roomCodes.findOne({ code }) : null;
  if (!found || !isLive(found, now)) {
    await audit(null, userActor(user), "share_code.join_failed", { ip, reason: !code ? "malformed" : !found ? "unknown" : "expired" });
    // One message for unknown, expired and revoked codes: nothing to learn by probing.
    throw new HttpError(404, "That code is not valid or has expired. Ask your partner for a new one.");
  }

  const shipmentId = found.shipmentId;
  const member = await c.members.findOne({ shipmentId, userId: user._id });
  if (member) return { shipmentId, as: "member", alreadyJoined: true };

  const existing = await c.guests.findOne({ shipmentId, userId: user._id });
  if (existing && existing.removedAt === null) return { shipmentId, as: "guest", alreadyJoined: true };
  if (existing) {
    // Removed by the exporter: a code they still hold must not let them straight back in.
    if (existing.removedAt && existing.codeId === found._id) {
      throw new HttpError(403, "You were removed from this room. Ask the exporter for a new code.");
    }
    await c.guests.updateOne({ _id: existing._id }, { $set: { removedAt: null, removedBy: null, codeId: found._id, joinedAt: now } });
  } else {
    await c.guests.insertOne({ _id: newId(), shipmentId, userId: user._id, codeId: found._id, joinedAt: now, removedAt: null, removedBy: null });
  }
  await c.roomCodes.updateOne({ _id: found._id }, { $inc: { uses: 1 } });
  await audit(shipmentId, userActor(user), "guest.joined", { name: user.name });
  await publish(shipmentId, "guest.joined");
  return { shipmentId, as: "guest", alreadyJoined: false };
}

/** Exporter/admin removes a guest. */
export async function removeGuest(ctx: MemberContext, guestId: string, now = new Date()): Promise<void> {
  const c = await cols();
  const guest = await c.guests.findOne({ _id: guestId, shipmentId: ctx.shipment._id, removedAt: null });
  if (!guest) throw new HttpError(404, "Guest not found");
  await c.guests.updateOne({ _id: guestId }, { $set: { removedAt: now, removedBy: ctx.user._id } });
  const u = await c.users.findOne({ _id: guest.userId }, { projection: { name: 1 } });
  await audit(ctx.shipment._id, userActor(ctx.user), "guest.removed", { name: u?.name ?? "a guest" });
  await publish(ctx.shipment._id, "guest.removed");
}

export type ChatAccess =
  | { kind: "member"; user: User; session: Session; shipment: Shipment; ctx: MemberContext }
  | { kind: "guest"; user: User; session: Session; shipment: Shipment };

/**
 * Chat-only access check: shipment members (requireMember rules) or active
 * guests with a full session. Use only on chat routes.
 */
export async function requireChatAccess(shipmentId: string): Promise<ChatAccess> {
  try {
    const ctx = await requireMember(shipmentId);
    return { kind: "member", user: ctx.user, session: ctx.session, shipment: ctx.shipment, ctx };
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 403) throw err;
    const { user, session } = await requireUser();
    if (session.sid) throw err;
    const c = await cols();
    const [guest, shipment] = await Promise.all([
      c.guests.findOne({ shipmentId, userId: user._id, removedAt: null }),
      c.shipments.findOne({ _id: shipmentId }),
    ]);
    if (!guest || !shipment) throw err;
    return { kind: "guest", user, session, shipment };
  }
}

/** Shipments the user can open as a guest (for the conversation list). */
export async function guestShipmentsFor(user: User, session: Pick<Session, "sid">): Promise<Shipment[]> {
  if (session.sid) return [];
  const c = await cols();
  const rows = await c.guests.find({ userId: user._id, removedAt: null }, { projection: { shipmentId: 1 } }).toArray();
  if (rows.length === 0) return [];
  return c.shipments.find({ _id: { $in: rows.map((r) => r.shipmentId) } }).sort({ updatedAt: -1 }).toArray();
}
