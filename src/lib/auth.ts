import { cookies } from "next/headers";
import { cols } from "./db";
import { SESSION_COOKIE, cookieOptions, decodeSession, encodeSession, type Session } from "./session";
import type { User } from "./types";

const DAY = 24 * 60 * 60;

/** Reads and verifies the session cookie. Returns null when signed out. */
export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return decodeSession(store.get(SESSION_COOKIE)?.value);
}

export async function getSessionUser(): Promise<{ user: User; session: Session } | null> {
  const session = await getSession();
  if (!session) return null;
  const { users, credentials } = await cols();
  const [user, cred] = await Promise.all([
    users.findOne({ _id: session.uid }),
    credentials.findOne({ _id: session.uid }, { projection: { sessionVersion: 1 } }),
  ]);
  // A password reset bumps sessionVersion, which invalidates older cookies.
  if (!user || (session.sv ?? 0) !== (cred?.sessionVersion ?? 0)) return null;
  return { user, session };
}

async function currentSessionVersion(userId: string): Promise<number> {
  const { credentials } = await cols();
  const cred = await credentials.findOne({ _id: userId }, { projection: { sessionVersion: 1 } });
  return cred?.sessionVersion ?? 0;
}

/** Full session (dashboard access). Call only from a Route Handler or Server Function. */
export async function startSession(userId: string, days = 7) {
  const store = await cookies();
  const exp = Math.floor(Date.now() / 1000) + days * DAY;
  const sv = await currentSessionVersion(userId);
  store.set(SESSION_COOKIE, encodeSession({ uid: userId, sid: null, exp, sv }), cookieOptions(days * DAY));
}

/** Magic-link session: pinned to one shipment and capped at the link's expiry. */
export async function startScopedSession(userId: string, shipmentId: string, expiresAt: Date) {
  const store = await cookies();
  const exp = Math.floor(expiresAt.getTime() / 1000);
  const maxAge = Math.max(60, exp - Math.floor(Date.now() / 1000));
  const sv = await currentSessionVersion(userId);
  store.set(SESSION_COOKIE, encodeSession({ uid: userId, sid: shipmentId, exp, sv }), cookieOptions(maxAge));
}

export async function endSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
