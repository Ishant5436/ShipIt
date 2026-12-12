import { describe, expect, it } from "vitest";
import { CODE_ALPHABET, CODE_LENGTH, formatCode, generateCode, isLive, normalizeCode } from "../src/lib/room-codes";

describe("room share codes", () => {
  it("generates 6 characters from the unambiguous alphabet", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const c = generateCode();
      expect(c).toHaveLength(CODE_LENGTH);
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
      seen.add(c);
    }
    expect(seen.size).toBeGreaterThan(495);
    expect(CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it("normalizes what people type or paste", () => {
    expect(normalizeCode("k7q-4mx")).toBe("K7Q4MX");
    expect(normalizeCode(" K7Q 4MX ")).toBe("K7Q4MX");
    expect(normalizeCode("K7Q4M")).toBeNull();
    expect(normalizeCode("K7Q4M0")).toBeNull(); // zero is not in the alphabet
    expect(normalizeCode({ code: "K7Q4MX" })).toBeNull();
    expect(normalizeCode("x".repeat(100))).toBeNull();
    expect(formatCode("K7Q4MX")).toBe("K7Q-4MX");
  });

  it("treats expired and revoked codes as dead", () => {
    const now = new Date("2026-12-12T00:00:00Z");
    const later = new Date("2026-12-19T00:00:00Z");
    expect(isLive({ expiresAt: later, revokedAt: null }, now)).toBe(true);
    expect(isLive({ expiresAt: now, revokedAt: null }, now)).toBe(false);
    expect(isLive({ expiresAt: later, revokedAt: now }, now)).toBe(false);
  });
});
