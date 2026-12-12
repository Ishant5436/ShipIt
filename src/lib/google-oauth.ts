import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";
import { env, secret } from "./env";

/**
 * "Continue with Google": OpenID Connect authorization code flow with PKCE.
 *
 * 1. /api/auth/google/start makes a state, a nonce and a PKCE verifier, keeps
 *    them in a short-lived signed cookie, and redirects to Google.
 * 2. /api/auth/google/callback checks the state against that cookie, swaps the
 *    code for tokens (sending the verifier), and verifies the ID token: RS256
 *    signature against Google's published keys, issuer, audience, expiry,
 *    nonce and a verified email.
 * 3. A known account (by Google subject, else by verified email) gets a normal
 *    session. A new person finishes on /signup/google (company and role),
 *    carried by a second signed cookie that holds only verified Google claims.
 */

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export const FLOW_COOKIE = "shipit_google_flow";
export const PENDING_COOKIE = "shipit_google_pending";
export const FLOW_TTL_SEC = 10 * 60;
export const PENDING_TTL_SEC = 15 * 60;

export type GoogleIntent = "login" | "signup";

export const googleConfig = () => ({
  clientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
  clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
  redirectUri: `${env.appUrl.replace(/\/+$/, "")}/api/auth/google/callback`,
});

export const googleConfigured = () => {
  const c = googleConfig();
  return Boolean(c.clientId && c.clientSecret);
};

/* ------------------------------------------------------------------ */
/* PKCE, state and nonce                                               */
/* ------------------------------------------------------------------ */

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export function authorizationUrl(input: { state: string; nonce: string; verifier: string; loginHint?: string }): string {
  const c = googleConfig();
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: input.state,
    nonce: input.nonce,
    code_challenge: pkceChallenge(input.verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
    ...(input.loginHint ? { login_hint: input.loginHint } : {}),
  }).toString();
  return url.toString();
}

/* ------------------------------------------------------------------ */
/* Signed cookies (same HMAC secret as sessions, separate purpose)     */
/* ------------------------------------------------------------------ */

const mac = (purpose: string, payload: string) =>
  createHmac("sha256", secret("SESSION_SECRET")).update(`google:${purpose}:${payload}`).digest("base64url");

export function seal(purpose: string, value: object, ttlSec: number, nowSec = Date.now() / 1000): string {
  const payload = Buffer.from(JSON.stringify({ ...value, exp: Math.floor(nowSec) + ttlSec })).toString("base64url");
  return `${payload}.${mac(purpose, payload)}`;
}

export function unseal<T extends object>(purpose: string, raw: string | undefined, nowSec = Date.now() / 1000): T | null {
  if (!raw) return null;
  const [payload, given] = raw.split(".");
  if (!payload || !given) return null;
  const a = Buffer.from(mac(purpose, payload));
  const b = Buffer.from(given);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as T & { exp?: unknown };
    if (typeof parsed.exp !== "number" || parsed.exp < nowSec) return null;
    return parsed;
  } catch {
    return null;
  }
}

export const sameToken = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export type FlowState = { state: string; nonce: string; verifier: string; intent: GoogleIntent };
export type PendingGoogle = { sub: string; email: string; name: string };

export const flowCookieOptions = (maxAge: number) => ({
  httpOnly: true,
  // Lax: Google sends the browser back with a top-level GET, which carries Lax cookies.
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge,
});

/* ------------------------------------------------------------------ */
/* Token exchange and ID token verification                            */
/* ------------------------------------------------------------------ */

export type GoogleClaims = { sub: string; email: string; name: string };

export class GoogleAuthError extends Error {
  constructor(public readonly code: "exchange" | "token" | "unverified_email") {
    super(code);
  }
}

export async function exchangeCode(code: string, verifier: string, fetcher: typeof fetch = fetch): Promise<string> {
  const c = googleConfig();
  const res = await fetcher(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: c.redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) throw new GoogleAuthError("exchange");
  const body = (await res.json().catch(() => null)) as { id_token?: unknown } | null;
  if (typeof body?.id_token !== "string") throw new GoogleAuthError("exchange");
  return body.id_token;
}

type Jwk = JsonWebKey & { kid?: string; kty?: string; alg?: string };
let jwksCache: { keys: Jwk[]; until: number } | null = null;

async function googleKeys(fetcher: typeof fetch, now: number, refresh = false): Promise<Jwk[]> {
  if (!refresh && jwksCache && jwksCache.until > now) return jwksCache.keys;
  const res = await fetcher(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!res.ok) throw new GoogleAuthError("token");
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache = { keys, until: now + 60 * 60 * 1000 };
  return keys;
}

/** Test hook: drop cached keys. */
export const resetGoogleKeys = () => {
  jwksCache = null;
};

const part = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Record<string, unknown>;

/**
 * Verifies a Google ID token and returns the claims ShipIt uses.
 * Rejects anything unsigned, signed with an unknown key, for another client,
 * expired, from another issuer, without our nonce, or with an unverified email.
 */
export async function verifyIdToken(
  idToken: string,
  expected: { nonce: string; clientId?: string },
  opts: { fetcher?: typeof fetch; nowMs?: number } = {},
): Promise<GoogleClaims> {
  const fetcher = opts.fetcher ?? fetch;
  const now = opts.nowMs ?? Date.now();
  const segments = idToken.split(".");
  if (segments.length !== 3) throw new GoogleAuthError("token");
  const [h, p, s] = segments;
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = part(h);
    claims = part(p);
  } catch {
    throw new GoogleAuthError("token");
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new GoogleAuthError("token");

  let jwk = (await googleKeys(fetcher, now)).find((k) => k.kid === header.kid);
  // Google rotates keys; refetch once before giving up.
  if (!jwk) jwk = (await googleKeys(fetcher, now, true)).find((k) => k.kid === header.kid);
  if (!jwk || jwk.kty !== "RSA") throw new GoogleAuthError("token");
  const key = createPublicKey({ key: jwk, format: "jwk" });
  const signed = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), key, Buffer.from(s, "base64url"));
  if (!signed) throw new GoogleAuthError("token");

  const clientId = expected.clientId ?? googleConfig().clientId;
  const nowSec = now / 1000;
  const audOk = claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId));
  if (!GOOGLE_ISSUERS.has(String(claims.iss))) throw new GoogleAuthError("token");
  if (!audOk) throw new GoogleAuthError("token");
  if (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== clientId) throw new GoogleAuthError("token");
  if (typeof claims.exp !== "number" || claims.exp + 60 < nowSec) throw new GoogleAuthError("token");
  if (typeof claims.iat === "number" && claims.iat - 300 > nowSec) throw new GoogleAuthError("token");
  if (typeof claims.nonce !== "string" || !sameToken(claims.nonce, expected.nonce)) throw new GoogleAuthError("token");
  if (typeof claims.sub !== "string" || !claims.sub) throw new GoogleAuthError("token");
  if (claims.email_verified !== true || typeof claims.email !== "string") throw new GoogleAuthError("unverified_email");

  const name = typeof claims.name === "string" ? claims.name.trim().slice(0, 80) : "";
  return { sub: claims.sub, email: claims.email.trim().toLowerCase(), name };
}
