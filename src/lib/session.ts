import { createHmac, timingSafeEqual } from "node:crypto";
import { secret } from "./env";

/**
 * ShipIt keeps one session format no matter how the user signed in
 * (demo picker locally, Supabase Auth in production, or a magic link).
 * A magic-link session carries `sid`, which pins it to a single shipment.
 */
export type Session = {
  uid: string;
  sid: string | null; // shipment scope for magic-link sessions
  exp: number; // unix seconds
  /** Session version; must match credentials.sessionVersion (missing = 0). */
  sv?: number;
};

export const SESSION_COOKIE = "shipit_session";

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (payload: string) =>
  createHmac("sha256", secret("SESSION_SECRET")).update(payload).digest("base64url");

export function encodeSession(s: Session): string {
  const payload = b64(JSON.stringify(s));
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(raw: string | undefined, nowSec = Date.now() / 1000): Session | null {
  if (!raw) return null;
  const [payload, mac] = raw.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const s = parsed as Partial<Session>;
  if (typeof s.uid !== "string" || typeof s.exp !== "number") return null;
  if (s.exp < nowSec) return null;
  return {
    uid: s.uid,
    sid: typeof s.sid === "string" ? s.sid : null,
    exp: s.exp,
    ...(typeof s.sv === "number" ? { sv: s.sv } : {}),
  };
}

export const cookieOptions = (maxAgeSec: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: maxAgeSec,
});
