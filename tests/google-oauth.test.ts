import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  GoogleAuthError,
  authorizationUrl,
  pkceChallenge,
  resetGoogleKeys,
  seal,
  unseal,
  verifyIdToken,
} from "@/lib/google-oauth";

process.env.GOOGLE_CLIENT_ID = "client-123.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: "jwk" }) as object), kid: "k1", alg: "RS256", use: "sig" };

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);

function token(claims: Record<string, unknown> = {}, opts: { kid?: string; key?: KeyObject; alg?: string } = {}) {
  const header = b64({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1", typ: "JWT" });
  const body = b64({
    iss: "https://accounts.google.com",
    aud: process.env.GOOGLE_CLIENT_ID,
    sub: "1098765",
    email: "Asha@Example.com",
    email_verified: true,
    name: "Asha Mehta",
    nonce: "n-1",
    iat: NOW / 1000 - 10,
    exp: NOW / 1000 + 3600,
    ...claims,
  });
  const sig = sign("RSA-SHA256", Buffer.from(`${header}.${body}`), opts.key ?? privateKey).toString("base64url");
  return `${header}.${body}.${sig}`;
}

let jwksCalls = 0;
const fetcher = (async () => {
  jwksCalls++;
  return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
}) as unknown as typeof fetch;

const check = (t: string, nonce = "n-1") => verifyIdToken(t, { nonce }, { fetcher, nowMs: NOW });
const rejects = async (t: string, code = "token", nonce?: string) => {
  const err = await check(t, nonce).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(GoogleAuthError);
  expect((err as GoogleAuthError).code).toBe(code);
};

describe("Google ID token verification", () => {
  beforeEach(() => {
    resetGoogleKeys();
    jwksCalls = 0;
  });

  it("accepts a valid token and normalizes the email", async () => {
    await expect(check(token())).resolves.toEqual({ sub: "1098765", email: "asha@example.com", name: "Asha Mehta" });
  });

  it("rejects a token signed by another key", async () => rejects(token({}, { key: other.privateKey })));
  it("rejects a tampered payload", async () => {
    const [h, , s] = token().split(".");
    await rejects(`${h}.${b64({ sub: "attacker", email: "x@y.z", email_verified: true })}.${s}`);
  });
  it("rejects alg none / non-RS256", async () => rejects(token({}, { alg: "HS256" })));
  it("rejects the wrong audience", async () => rejects(token({ aud: "someone-else" })));
  it("rejects another issuer", async () => rejects(token({ iss: "https://evil.example" })));
  it("rejects an expired token", async () => rejects(token({ exp: NOW / 1000 - 120 })));
  it("rejects a nonce mismatch", async () => rejects(token(), "token", "n-2"));
  it("rejects an unverified email", async () => rejects(token({ email_verified: false }), "unverified_email"));

  it("refetches keys once for an unknown kid, then rejects", async () => {
    await rejects(token({}, { kid: "rotated" }));
    expect(jwksCalls).toBe(2);
  });
});

describe("Google flow helpers", () => {
  it("builds an S256 PKCE challenge per RFC 7636", () => {
    // RFC 7636 appendix B test vector.
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(createHash("sha256").update("x").digest("base64url")).toBe(pkceChallenge("x"));
  });

  it("puts state, nonce and the challenge (never the verifier) in the auth URL", () => {
    const url = new URL(authorizationUrl({ state: "s1", nonce: "n1", verifier: "secret-verifier" }));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("state")).toBe("s1");
    expect(url.searchParams.get("nonce")).toBe("n1");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.toString()).not.toContain("secret-verifier");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/auth\/google\/callback$/);
  });

  it("seals cookies that cannot be tampered with, reused for another purpose, or used after expiry", () => {
    const raw = seal("flow", { state: "abc" }, 600, 1000);
    expect(unseal<{ state: string }>("flow", raw, 1100)?.state).toBe("abc");
    expect(unseal("pending", raw, 1100)).toBeNull();
    expect(unseal("flow", raw, 1601)).toBeNull();
    const [payload, mac] = raw.split(".");
    const forged = Buffer.from(JSON.stringify({ state: "evil", exp: 9e9 })).toString("base64url");
    expect(unseal("flow", `${forged}.${mac}`, 1100)).toBeNull();
    expect(unseal("flow", `${payload}.x${mac.slice(1)}`, 1100)).toBeNull();
  });
});
