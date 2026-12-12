import { describe, expect, it } from "vitest";
import { MAGIC_LINK_TTL_MS, isMagicLinkValid } from "@/lib/access";
import { decodeSession, encodeSession, type Session } from "@/lib/session";

const issuedAt = new Date("2026-03-10T09:00:00Z");
const link = { expiresAt: new Date(issuedAt.getTime() + MAGIC_LINK_TTL_MS) };

describe("magic link expiry (FR-04)", () => {
  it("uses a 72 hour lifetime", () => {
    expect(MAGIC_LINK_TTL_MS).toBe(72 * 60 * 60 * 1000);
  });

  it("is valid one second before 72 h", () => {
    expect(isMagicLinkValid(link, new Date(issuedAt.getTime() + MAGIC_LINK_TTL_MS - 1000))).toBe(true);
  });

  it("is invalid at 72 h and after", () => {
    expect(isMagicLinkValid(link, new Date(issuedAt.getTime() + MAGIC_LINK_TTL_MS))).toBe(false);
    expect(isMagicLinkValid(link, new Date(issuedAt.getTime() + MAGIC_LINK_TTL_MS + 1000))).toBe(false);
  });
});

describe("session cookie", () => {
  const nowSec = 1_800_000_000;
  const session: Session = { uid: "user-1", sid: "shipment-1", exp: nowSec + 3600 };

  it("round trips a magic-link session", () => {
    const raw = encodeSession(session);
    expect(decodeSession(raw, nowSec)).toEqual(session);
  });

  it("round trips a full session with no shipment scope", () => {
    const full: Session = { uid: "user-2", sid: null, exp: nowSec + 60 };
    expect(decodeSession(encodeSession(full), nowSec)).toEqual(full);
  });

  it("rejects a tampered signature", () => {
    const raw = encodeSession(session);
    const [payload, mac] = raw.split(".");
    const flipped = mac.slice(0, -1) + (mac.endsWith("A") ? "B" : "A");
    expect(decodeSession(`${payload}.${flipped}`, nowSec)).toBeNull();
  });

  it("rejects a tampered payload that keeps the old signature", () => {
    const raw = encodeSession(session);
    const [, mac] = raw.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "admin-1", sid: null, exp: nowSec + 3600 })).toString("base64url");
    expect(decodeSession(`${forged}.${mac}`, nowSec)).toBeNull();
  });

  it("rejects an expired session", () => {
    const raw = encodeSession({ ...session, exp: nowSec - 1 });
    expect(decodeSession(raw, nowSec)).toBeNull();
  });

  it("rejects missing or malformed cookies", () => {
    expect(decodeSession(undefined, nowSec)).toBeNull();
    expect(decodeSession("", nowSec)).toBeNull();
    expect(decodeSession("not-a-cookie", nowSec)).toBeNull();
  });
});
