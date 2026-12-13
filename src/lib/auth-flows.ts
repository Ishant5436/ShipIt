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
import { publicBaseUrl } from "./public-url";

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
/* Sign up                                                             */
/* ------------------------------------------------------------------ */

export const SIGNUP_ROLES = ["exporter", "forwarder", "cha", "transporter", "shipping_line", "warehouse"] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];
export const ACCOUNT_EXISTS_ERROR =
  "An account with this email already exists. If a shipment partner invited you, open the invite link they sent, or use Forgot password to set a password and sign in.";

const cleanText = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max + 1) : "";

/**
 * Self-service sign-up. Creates a user and a password credential, then the
 * route starts a normal session. Rules:
 * - throttled per IP (5 an hour) and per email (3 an hour)
 * - the password policy used for resets (length, no common words, no name/email)
 * - an email that already has a user row is never taken over, even when it has
 *   no password yet (invited partners use their link or Forgot password, which
 *   proves they own the inbox)
 * - admin can never be chosen
 */
export async function signUp(input: {
  name: unknown;
  email: unknown;
  org: unknown;
  role: unknown;
  password: unknown;
  ip: string;
}): Promise<FlowResult<User>> {
  const [byIp] = await Promise.all([rateLimit(`signup:ip:${input.ip}`, 5, 60 * 60)]);
  if (!byIp.ok) return tooMany(byIp.retryAfterSec);

  const email = normalizeEmail(input.email);
  const name = cleanText(input.name, 80);
  const org = cleanText(input.org, 120);
  const role = SIGNUP_ROLES.find((r) => r === input.role);
  const password = typeof input.password === "string" ? input.password : "";
  if (!email) return { ok: false, status: 400, error: "Enter a valid email address." };
  if (name.length < 2 || name.length > 80) return { ok: false, status: 400, error: "Enter your full name (2 to 80 characters)." };
  if (org.length < 2 || org.length > 120) return { ok: false, status: 400, error: "Enter your company name (2 to 120 characters)." };
  if (!role) return { ok: false, status: 400, error: "Choose what you work as." };
  const problems = validatePassword(password, { email, name });
  if (problems.length > 0) return { ok: false, status: 400, error: problems.join(" ") };

  const byEmail = await rateLimit(`signup:email:${email}`, 3, 60 * 60);
  if (!byEmail.ok) return tooMany(byEmail.retryAfterSec);

  const c = await cols();
  if (await c.users.findOne({ email }, { projection: { _id: 1 } })) {
    await audit(null, authActor, "auth.signup.failure", { email, ip: input.ip, reason: "exists" });
    return { ok: false, status: 409, error: ACCOUNT_EXISTS_ERROR };
  }

  if (modes.supabaseAuth) {
    // Sign-in checks Supabase in this mode, so the account must exist there too.
    const { error } = await anonSupabase().auth.signUp({ email, password });
    if (error) {
      await audit(null, authActor, "auth.signup.failure", { email, ip: input.ip, reason: "supabase_rejected" });
      return { ok: false, status: 400, error: "Could not create the account. Try a different password or sign in." };
    }
  }

  const user: User = { _id: newId(), name, email, org, role, createdAt: new Date() };
  try {
    await c.users.insertOne(user);
  } catch (err) {
    // Unique email index: a parallel sign-up won the race.
    if ((err as { code?: number }).code === 11000) return { ok: false, status: 409, error: ACCOUNT_EXISTS_ERROR };
    throw err;
  }
  await setPassword(user._id, password);
  await audit(null, asActor(user), "auth.signup.success", { ip: input.ip, role });
  return { ok: true, value: user };
}

/* ------------------------------------------------------------------ */
/* Continue with Google                                                */
/* ------------------------------------------------------------------ */

export const GOOGLE_ADMIN_ERROR = "Admin accounts sign in with their password.";
export const GOOGLE_LINKED_ELSEWHERE_ERROR = "This email is already linked to a different Google account. Sign in with your password.";

/**
 * Matches verified Google claims to a ShipIt account:
 * - by Google subject first, then by verified email, which links the account
 *   (the same inbox proof Forgot password relies on)
 * - admin accounts never sign in with Google
 * - an email already linked to another Google subject is refused
 * Returns the user to sign in, or null when this is a new person.
 */
export async function signInWithGoogle(claims: { sub: string; email: string }, ip: string): Promise<FlowResult<User | null>> {
  const byIp = await rateLimit(`google:ip:${ip}`, 20, 15 * 60);
  if (!byIp.ok) return tooMany(byIp.retryAfterSec);
  const email = normalizeEmail(claims.email);
  if (!email) return { ok: false, status: 400, error: "Google did not share a usable email address." };

  const { users } = await cols();
  let user = await users.findOne({ googleSub: claims.sub });
  if (!user) {
    const byEmail = await users.findOne({ email });
    if (byEmail?.googleSub && byEmail.googleSub !== claims.sub) {
      await audit(null, asActor(byEmail), "auth.google.failure", { ip, reason: "other_subject" });
      return { ok: false, status: 409, error: GOOGLE_LINKED_ELSEWHERE_ERROR };
    }
    if (byEmail) {
      if (byEmail.role === "admin") {
        await audit(null, asActor(byEmail), "auth.google.failure", { ip, reason: "admin" });
        return { ok: false, status: 403, error: GOOGLE_ADMIN_ERROR };
      }
      await users.updateOne({ _id: byEmail._id, googleSub: { $exists: false } }, { $set: { googleSub: claims.sub } });
      await audit(null, asActor(byEmail), "auth.google.linked", { ip });
      user = { ...byEmail, googleSub: claims.sub };
    }
  }
  if (!user) return { ok: true, value: null };
  if (user.role === "admin") {
    await audit(null, asActor(user), "auth.google.failure", { ip, reason: "admin" });
    return { ok: false, status: 403, error: GOOGLE_ADMIN_ERROR };
  }
  await audit(null, asActor(user), "auth.login.success", { ip, method: "google" });
  return { ok: true, value: user };
}

/** Creates the account for a new Google user once they add their company and role. No password is set; Forgot password can add one later. */
export async function completeGoogleSignup(input: {
  pending: { sub: string; email: string; name: string };
  name: unknown;
  org: unknown;
  role: unknown;
  ip: string;
}): Promise<FlowResult<User>> {
  const byIp = await rateLimit(`signup:ip:${input.ip}`, 5, 60 * 60);
  if (!byIp.ok) return tooMany(byIp.retryAfterSec);
  const email = normalizeEmail(input.pending.email);
  const name = cleanText(input.name, 80);
  const org = cleanText(input.org, 120);
  const role = SIGNUP_ROLES.find((r) => r === input.role);
  if (!email) return { ok: false, status: 400, error: "Google did not share a usable email address." };
  if (name.length < 2 || name.length > 80) return { ok: false, status: 400, error: "Enter your full name (2 to 80 characters)." };
  if (org.length < 2 || org.length > 120) return { ok: false, status: 400, error: "Enter your company name (2 to 120 characters)." };
  if (!role) return { ok: false, status: 400, error: "Choose what you work as." };

  const { users } = await cols();
  const user: User = { _id: newId(), name, email, org, role, googleSub: input.pending.sub, createdAt: new Date() };
  try {
    await users.insertOne(user);
  } catch (err) {
    // Unique email or googleSub: the account was made meanwhile; sign in instead.
    if ((err as { code?: number }).code === 11000) return { ok: false, status: 409, error: "This account already exists. Continue with Google again to sign in." };
    throw err;
  }
  await audit(null, asActor(user), "auth.signup.success", { ip: input.ip, role, method: "google" });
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
  const link = `${publicBaseUrl()}/reset-password#token=${raw}`;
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
