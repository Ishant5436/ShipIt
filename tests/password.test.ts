import { describe, expect, it } from "vitest";
import { hashPassword, needsRehash, verifyOrDummy, verifyPassword } from "../src/lib/password";
import { validatePassword } from "../src/lib/password-policy";

describe("password hashing", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("tide charts and teak crates");
    expect(hash.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await verifyPassword("tide charts and teak crates", hash)).toBe(true);
    expect(await verifyPassword("tide charts and teak crate", hash)).toBe(false);
  }, 30_000);

  it("salts every hash", async () => {
    const [a, b] = await Promise.all([hashPassword("same input here"), hashPassword("same input here")]);
    expect(a).not.toBe(b);
  }, 30_000);

  it("rejects tampered or malformed hashes instead of throwing", async () => {
    const hash = await hashPassword("anchor lines at dawn");
    const parts = hash.split("$");
    const tampered = [...parts.slice(0, 5), Buffer.from("x".repeat(64)).toString("base64url")].join("$");
    expect(await verifyPassword("anchor lines at dawn", tampered)).toBe(false);
    expect(await verifyPassword("anchor lines at dawn", "not-a-hash")).toBe(false);
    expect(await verifyPassword("anchor lines at dawn", "scrypt$99999999$8$1$aa$bb")).toBe(false);
  }, 30_000);

  it("flags hashes made with older parameters for upgrade", async () => {
    const hash = await hashPassword("container yard 7");
    expect(needsRehash(hash)).toBe(false);
    expect(needsRehash(hash.replace("scrypt$32768$", "scrypt$16384$"))).toBe(true);
  }, 30_000);

  it("still runs a verification for unknown accounts and returns false", async () => {
    expect(await verifyOrDummy("whatever password", null)).toBe(false);
  }, 30_000);

  it("refuses inputs over the maximum length", async () => {
    await expect(hashPassword("a".repeat(129))).rejects.toThrow();
    const hash = await hashPassword("fine length passphrase");
    expect(await verifyPassword("a".repeat(129), hash)).toBe(false);
  }, 30_000);
});

describe("password policy", () => {
  const who = { email: "ravi@kumartransport.in", name: "Ravi Kumar" };

  it("accepts a long, unrelated passphrase", () => {
    expect(validatePassword("monsoon trucks reach jnpt early", who)).toEqual([]);
  });

  it("rejects short, repetitive, common and personal passwords", () => {
    expect(validatePassword("short1", who).join(" ")).toMatch(/at least 10/);
    expect(validatePassword("aaaaaaaaaaaa", who).join(" ")).toMatch(/varied/);
    expect(validatePassword("MyPassword2026", who).join(" ")).toMatch(/common/);
    expect(validatePassword("ravi-loves-trucks", who).join(" ")).toMatch(/name or email/);
    expect(validatePassword("kumar transport 99", who).join(" ")).toMatch(/name or email/);
  });

  it("caps the length", () => {
    expect(validatePassword("ab cd ef gh ".repeat(20), who).join(" ")).toMatch(/at most 128/);
  });
});
