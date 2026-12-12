import { createHash, randomBytes } from "node:crypto";
import { after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cols, newId } from "./db";
import { env, modes } from "./env";
import { audit } from "./audit";
import { sendEmail } from "./email";
import { hashPassword, needsRehash, validatePassword, verifyOrDummy, MAX_PASSWORD_LENGTH } from "./password";
import { normalizeEmail, rateLimit } from "./security";
import type { Actor, User } from "./types";

/**
 * Sign-in and password reset. Route handlers call these, then set the
 * session cookie on success. Rules applied throughout:
 * - one generic error for every sign-in failure (no account enumeration)
 * - the forgot-password response is identical whether or not the email exists
 * - throttling per IP and per email, plus a 15 minute lock after 5 failures
 * - reset tokens: 32 random bytes, only the sha256 stored, 30 minutes, single use
 * - a password reset revokes every existing session (sessionVersion bump)
 */
export type FlowResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string; retryAfterSec?: number };

export const GENERIC_LOGIN_ERROR = "Email or password is incorrect.";
export const RESET_SENT_MESSAGE =
  "If an account exists for that email, we have sent a link to reset the password. It expires in 30 minutes.";
const INVALID_RESET = "This reset link is invalid or has expired. Request a new one.";

/** Turns a failed flow into a JSON response (with Retry-After for 429). */
export function flowError(r: { status: number; error: string; retryAfterSec?: number }): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (r.retryAfterSec) headers["Retry-After"] = String(r.retryAfterSec);
  return Response.json({ error: r.error }, { status: r.status, headers });
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

const LOCK_AFTER_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
export const RESET_TTL_MS = 30 * 60 * 1000;

const authActor: Actor = { type: "system", id: "auth", name: "Sign-in" };
const asActor = (u: User): Actor => ({ type: "user", id: u._id, name: u.name });
export const hashResetToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

const anonSupabase = () => createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false } });

function tooMany(retryAfterSec: number): FlowResult<never> {
  const mins = Math.ceil(retryAfterSec / 60);
  return { ok: false, status: 429, error: `Too many attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`, retryAfterSec };
}

/** Runs after the response is sent; inline when outside a request (tests, scripts). */
function later(fn: () => Promise<void>) {
  const run = () => fn().catch((err: unknown) => console.error("auth background task failed", err));
  try {
    after(run);
  } catch {
    void run();
  }
}

/* ------------------------------------------------------------------ */
/* Sign in                                                             */
/* ------------------------------------------------------------------ */

export async function loginWithPassword(input: { email: unknown; password: unknown; ip: string }): Promise<FlowResult<User>> {
  const email = normalizeEmail(input.email);
  const password = typeof input.password === "string" ? input.password : "";
  if (!email || !password || password.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, status: 401, error: GENERIC_LOGIN_ERROR };
  }

  const [byIp, byEmail] = await Promise.all([
    rateLimit(`login:ip:${input.ip}`, 30, 15 * 60),
    rateLimit(`login:email:${email}`, 10, 15 * 60),
  ]);
  if (!byIp.ok || !byEmail.ok) return tooMany(Math.max(byIp.ok ? 0 : byIp.retryAfterSec, byEmail.ok ? 0 : byEmail.retryAfterSec));

  if (modes.supabaseAuth) return supabaseLogin(email, password, input.ip);

  const c = await cols();
  const user = await c.users.findOne({ email });
  const cred = user ? await c.credentials.findOne({ _id: user._id }) : null;
  // Always run one scrypt verification so timing is the same for unknown emails.
  const passwordOk = await verifyOrDummy(password, cred?.passwordHash ?? null);
  const now = new Date();

  if (cred?.lockedUntil && cred.lockedUntil > now) {
    await audit(null, user ? asActor(user) : authActor, "auth.login.failure", { email, ip: input.ip, reason: "locked" });
    return { ok: false, status: 401, error: `${GENERIC_LOGIN_ERROR} After repeated failures, sign-in pauses for 15 minutes.` };
  }

  if (!user || !cred || !passwordOk) {
    if (user && cred) {
      const base = cred.lockedUntil && cred.lockedUntil <= now ? 0 : cred.failedCount;
      const failed = base + 1;
      await c.credentials.updateOne(
        { _id: cred._id },
        { $set: { failedCount: failed, lockedUntil: failed >= LOCK_AFTER_FAILURES ? new Date(now.getTime() + LOCK_MS) : null } },
      );
    }
    await audit(null, user ? asActor(user) : authActor, "auth.login.failure", {
      email,
      ip: input.ip,
      reason: !user ? "unknown_email" : !cred ? "no_password_set" : "bad_password",
    });
    return { ok: false, status: 401, error: GENERIC_LOGIN_ERROR };
  }

  const update: Record<string, unknown> = { failedCount: 0, lockedUntil: null, lastLoginAt: now };
  if (needsRehash(cred.passwordHash)) update.passwordHash = await hashPassword(password);
  await c.credentials.updateOne({ _id: cred._id }, { $set: update });
  await audit(null, asActor(user), "auth.login.success", { ip: input.ip, method: "password" });
  return { ok: true, value: user };
}

async function supabaseLogin(email: string, password: string, ip: string): Promise<FlowResult<User>> {
  const { data, error } = await anonSupabase().auth.signInWithPassword({ email, password });
  const c = await cols();
  const user = await c.users.findOne({ email });
  if (error || !data.user || !user) {
    await audit(null, user ? asActor(user) : authActor, "auth.login.failure", { email, ip, reason: "supabase_rejected" });
    return { ok: false, status: 401, error: GENERIC_LOGIN_ERROR };
  }
  await c.users.updateOne({ _id: user._id }, { $set: { supabaseId: data.user.id } });
  await audit(null, asActor(user), "auth.login.success", { ip, method: "supabase_password" });
  return { ok: true, value: user };
}

/* ------------------------------------------------------------------ */
/* Forgot password                                                     */
/* ------------------------------------------------------------------ */

export async function requestPasswordReset(input: { email: unknown; ip: string }): Promise<FlowResult<string>> {
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, status: 400, error: "Enter a valid email address." };
  const [byIp, byEmail] = await Promise.all([
    rateLimit(`forgot:ip:${input.ip}`, 10, 60 * 60),
    rateLimit(`forgot:email:${email}`, 3, 60 * 60),
  ]);
  if (!byIp.ok || !byEmail.ok) return tooMany(Math.max(byIp.ok ? 0 : byIp.retryAfterSec, byEmail.ok ? 0 : byEmail.retryAfterSec));

  // The lookup and email happen after the response, so a known and an
  // unknown address take the same time and get the same answer.
  later(() => sendResetEmail(email, input.ip));
  return { ok: true, value: RESET_SENT_MESSAGE };
}

async function sendResetEmail(email: string, ip: string): Promise<void> {
  const c = await cols();
  const user = await c.users.findOne({ email });
  if (!user) {
    await audit(null, authActor, "auth.reset.unknown_email", { email, ip });
    return;
  }
  if (modes.supabaseAuth) {
    const { error } = await anonSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${env.appUrl}/reset-password` });
    if (error) console.error("supabase resetPasswordForEmail failed", error.message);
    await audit(null, asActor(user), "auth.reset.requested", { ip, provider: "supabase" });
    return;
  }
  const raw = await issueResetToken(user._id, ip);
  // The token travels in the URL fragment (#), which browsers never send to
  // a server, so it cannot end up in access logs or proxies.
  const link = `${env.appUrl}/reset-password#token=${raw}`;
  await sendEmail({
    to: email,
    subject: "Reset your ShipIt password",
    text:
      `Hi ${user.name},\n\nSomeone asked to reset the password for your ShipIt account. ` +
      `If it was you, open this link within 30 minutes:\n\n${link}\n\n` +
      `If it was not you, ignore this email; your password stays the same.\nRequest came from IP ${ip}.\n`,
  });
  await audit(null, asActor(user), "auth.reset.requested", { ip, provider: "local" });
}

/** Issues a reset token and revokes any earlier unused ones for this user. */
export async function issueResetToken(userId: string, ip: string, now = new Date()): Promise<string> {
  const c = await cols();
  await c.authTokens.updateMany({ userId, purpose: "password_reset", usedAt: null }, { $set: { usedAt: now } });
  const raw = randomBytes(32).toString("base64url");
  await c.authTokens.insertOne({
    _id: newId(),
    purpose: "password_reset",
    tokenHash: hashResetToken(raw),
    userId,
    expiresAt: new Date(now.getTime() + RESET_TTL_MS),
    usedAt: null,
    createdAt: now,
    requestIp: ip,
  });
  return raw;
}

/* ------------------------------------------------------------------ */
/* Reset password                                                      */
/* ------------------------------------------------------------------ */

export async function resetPassword(input: { token: unknown; password: unknown; ip: string }): Promise<FlowResult<User>> {
  const token = typeof input.token === "string" ? input.token : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!token || token.length > 200) return { ok: false, status: 400, error: INVALID_RESET };
  const byIp = await rateLimit(`reset:ip:${input.ip}`, 20, 60 * 60);
  if (!byIp.ok) return tooMany(byIp.retryAfterSec);

  const c = await cols();
  const now = new Date();
  const tokenHash = hashResetToken(token);
  const live = { tokenHash, purpose: "password_reset" as const, usedAt: null, expiresAt: { $gt: now } };
  const rec = await c.authTokens.findOne(live);
  const user = rec ? await c.users.findOne({ _id: rec.userId }) : null;
  if (!rec || !user) return { ok: false, status: 400, error: INVALID_RESET };

  // Check the policy before spending the token, so the user can fix and retry.
  const problems = validatePassword(password, { email: user.email, name: user.name });
  if (problems.length) return { ok: false, status: 400, error: problems.join(" ") };

  // Atomic single use: only one request can flip usedAt from null.
  const consumed = await c.authTokens.findOneAndUpdate({ _id: rec._id, ...live }, { $set: { usedAt: now } });
  if (!consumed) return { ok: false, status: 400, error: INVALID_RESET };

  await setPassword(user._id, password, now);
  await c.authTokens.updateMany({ userId: user._id, purpose: "password_reset", usedAt: null }, { $set: { usedAt: now } });
  await audit(null, asActor(user), "auth.password.reset", { ip: input.ip });
  later(async () => {
    await sendEmail({
      to: user.email,
      subject: "Your ShipIt password was changed",
      text: `Hi ${user.name},\n\nYour ShipIt password was just changed and every other session was signed out. If this was not you, reset it again now and tell your exporter.\n`,
    });
  });
  return { ok: true, value: user };
}

/**
 * Sets a password and bumps sessionVersion, which signs out every existing
 * session (including magic-link sessions) for this user.
 */
export async function setPassword(userId: string, password: string, now = new Date()): Promise<void> {
  const c = await cols();
  await c.credentials.updateOne(
    { _id: userId },
    {
      $set: { passwordHash: await hashPassword(password), passwordChangedAt: now, failedCount: 0, lockedUntil: null },
      $inc: { sessionVersion: 1 },
      $setOnInsert: { lastLoginAt: null },
    },
    { upsert: true },
  );
  // Once a password exists, outstanding magic links for this person stop
  // working too: a forwarded invite email can no longer open a session.
  await c.magicLinks.updateMany({ userId, expiresAt: { $gt: now } }, { $set: { expiresAt: now } });
}

/**
 * Supabase mode: the browser finishes recovery with supabase-js updateUser().
 * The server then verifies the access token, revokes old ShipIt sessions and
 * signs the user in.
 */
export async function completeSupabaseRecovery(accessToken: unknown, ip: string): Promise<FlowResult<User>> {
  if (!modes.supabaseAuth || typeof accessToken !== "string") return { ok: false, status: 400, error: INVALID_RESET };
  const { data, error } = await anonSupabase().auth.getUser(accessToken);
  const email = normalizeEmail(data.user?.email);
  if (error || !email) return { ok: false, status: 400, error: INVALID_RESET };
  const c = await cols();
  const user = await c.users.findOne({ email });
  if (!user) return { ok: false, status: 400, error: INVALID_RESET };
  const now = new Date();
  await c.credentials.updateOne(
    { _id: user._id },
    {
      $set: { passwordChangedAt: now, failedCount: 0, lockedUntil: null },
      $inc: { sessionVersion: 1 },
      $setOnInsert: { passwordHash: "managed-by-supabase", lastLoginAt: null },
    },
    { upsert: true },
  );
  await audit(null, asActor(user), "auth.password.reset", { ip, provider: "supabase" });
  return { ok: true, value: user };
}
