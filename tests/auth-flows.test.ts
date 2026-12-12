import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Integration tests for sign-in and password reset against the local mongod,
 * in a separate "shipit_test" database that is dropped before and after.
 * Skipped automatically when no local MongoDB is reachable.
 */
process.env.MONGODB_DB = "shipit_test";
process.env.SHIPIT_DISPATCH = "off";

type Flows = typeof import("../src/lib/auth-flows");
type Db = typeof import("../src/lib/db");

let flows: Flows;
let db: Db;
let mongoUp = true;
const ip = "203.0.113.7";
const GOOD = "harbour cranes at night";
const NEW_GOOD = "brine and cardamom crates";

async function makeUser(email: string, name = "Test Person") {
  const c = await db.cols();
  const _id = db.newId();
  await c.users.insertOne({ _id, email, name, org: "Test Org", role: "transporter", createdAt: new Date() });
  await flows.setPassword(_id, GOOD);
  return _id;
}

beforeAll(async () => {
  db = await import("../src/lib/db");
  flows = await import("../src/lib/auth-flows");
  try {
    await (await db.getDb()).dropDatabase();
    await db.closeDb();
    await db.getDb();
  } catch {
    mongoUp = false;
  }
}, 30_000);

afterAll(async () => {
  if (mongoUp) await (await db.getDb()).dropDatabase();
  await db.closeDb();
});

describe("sign in", () => {
  it("accepts the right password and gives one generic error otherwise", async (ctx) => {
    if (!mongoUp) ctx.skip();
    await makeUser("login@example.com");
    const ok = await flows.loginWithPassword({ email: " Login@Example.com ", password: GOOD, ip });
    expect(ok.ok).toBe(true);

    const wrong = await flows.loginWithPassword({ email: "login@example.com", password: "nope nope nope", ip });
    const unknown = await flows.loginWithPassword({ email: "nobody@example.com", password: GOOD, ip });
    expect(wrong).toMatchObject({ ok: false, status: 401, error: flows.GENERIC_LOGIN_ERROR });
    expect(unknown).toMatchObject({ ok: false, status: 401, error: flows.GENERIC_LOGIN_ERROR });
  }, 60_000);

  it("locks the account for 15 minutes after 5 failures, even for the right password", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const id = await makeUser("lock@example.com");
    for (let i = 0; i < 5; i++) await flows.loginWithPassword({ email: "lock@example.com", password: `wrong guess ${i}`, ip });
    const c = await db.cols();
    const cred = await c.credentials.findOne({ _id: id });
    expect(cred?.lockedUntil?.getTime()).toBeGreaterThan(Date.now() + 14 * 60 * 1000);
    expect((await flows.loginWithPassword({ email: "lock@example.com", password: GOOD, ip })).ok).toBe(false);

    // Once the lock window has passed, the right password works again.
    await c.credentials.updateOne({ _id: id }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await flows.loginWithPassword({ email: "lock@example.com", password: GOOD, ip })).ok).toBe(true);
  }, 60_000);

  it("throttles repeated attempts for one email with 429 and a retry time", async (ctx) => {
    if (!mongoUp) ctx.skip();
    let last: Awaited<ReturnType<Flows["loginWithPassword"]>> | null = null;
    for (let i = 0; i < 11; i++) {
      last = await flows.loginWithPassword({ email: "spray@example.com", password: "guess guess guess", ip: `198.51.100.${i}` });
    }
    expect(last).toMatchObject({ ok: false, status: 429 });
    expect(last && !last.ok ? last.retryAfterSec : 0).toBeGreaterThan(0);
  }, 60_000);
});

describe("password reset", () => {
  it("answers the same way for known and unknown emails", async (ctx) => {
    if (!mongoUp) ctx.skip();
    await makeUser("known@example.com");
    const known = await flows.requestPasswordReset({ email: "known@example.com", ip });
    const unknown = await flows.requestPasswordReset({ email: "ghost@example.com", ip });
    expect(known).toEqual(unknown);

    // The email is sent in the background; it carries the token in the URL fragment.
    const c = await db.cols();
    let mail = null;
    for (let i = 0; i < 40 && !mail; i++) {
      mail = await c.outbox.findOne({ to: "known@example.com", subject: /Reset/ });
      if (!mail) await new Promise((r) => setTimeout(r, 50));
    }
    expect(mail?.text).toMatch(/\/reset-password#token=[A-Za-z0-9_-]{40,}/);
    expect(await c.outbox.findOne({ to: "ghost@example.com" })).toBeNull();
  }, 60_000);

  it("rejects a weak password without spending the token, then works once only", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const id = await makeUser("reset@example.com", "Reset Person");
    const c = await db.cols();
    const before = (await c.credentials.findOne({ _id: id }))?.sessionVersion ?? 0;
    const token = await flows.issueResetToken(id, ip);

    const weak = await flows.resetPassword({ token, password: "short", ip });
    expect(weak).toMatchObject({ ok: false, status: 400 });

    const ok = await flows.resetPassword({ token, password: NEW_GOOD, ip });
    expect(ok.ok).toBe(true);
    expect((await c.credentials.findOne({ _id: id }))?.sessionVersion).toBe(before + 1);

    const again = await flows.resetPassword({ token, password: "another fine passphrase", ip });
    expect(again).toMatchObject({ ok: false, status: 400 });

    expect((await flows.loginWithPassword({ email: "reset@example.com", password: GOOD, ip })).ok).toBe(false);
    expect((await flows.loginWithPassword({ email: "reset@example.com", password: NEW_GOOD, ip })).ok).toBe(true);
  }, 60_000);

  it("refuses expired tokens and tokens replaced by a newer request", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const id = await makeUser("expire@example.com");
    const old = await flows.issueResetToken(id, ip, new Date(Date.now() - flows.RESET_TTL_MS - 60_000));
    expect((await flows.resetPassword({ token: old, password: NEW_GOOD, ip })).ok).toBe(false);

    const first = await flows.issueResetToken(id, ip);
    const second = await flows.issueResetToken(id, ip);
    expect((await flows.resetPassword({ token: first, password: NEW_GOOD, ip })).ok).toBe(false);
    expect((await flows.resetPassword({ token: second, password: NEW_GOOD, ip })).ok).toBe(true);
  }, 60_000);

  it("ends the person's open magic links once a password is set", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const { issueMagicLink, resolveMagicLink } = await import("../src/lib/access");
    const c = await db.cols();
    const _id = db.newId();
    await c.users.insertOne({ _id, email: "partner@example.com", name: "Partner Person", org: "P Org", role: "cha", createdAt: new Date() });
    const raw = (await issueMagicLink({ shipmentId: "s-1", userId: _id, role: "cha", createdBy: "x" })).url.split("/m/")[1];
    await expect(resolveMagicLink(raw)).resolves.toMatchObject({ userId: _id });

    const token = await flows.issueResetToken(_id, ip);
    expect((await flows.resetPassword({ token, password: NEW_GOOD, ip })).ok).toBe(true);
    await expect(resolveMagicLink(raw)).rejects.toMatchObject({ status: 410 });
  }, 60_000);

  it("stores only a hash of the token", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const id = await makeUser("hash@example.com");
    const raw = await flows.issueResetToken(id, ip);
    const c = await db.cols();
    const rec = await c.authTokens.findOne({ userId: id, usedAt: null });
    expect(rec?.tokenHash).toBe(flows.hashResetToken(raw));
    expect(JSON.stringify(rec)).not.toContain(raw);
  }, 30_000);
});

describe("shipment invitations", () => {
  it("reuses an existing partnership with the same role and refuses to overwrite its role", async (test) => {
    if (!mongoUp) test.skip();
    const { createShipment, invitePartner } = await import("../src/lib/ops");
    const { resolveMagicLink } = await import("../src/lib/access");
    const c = await db.cols();
    const user = {
      _id: db.newId(), name: "Test exporter", email: "exporter-invite@example.com",
      org: "Invite Test", role: "exporter" as const, createdAt: new Date(),
    };
    await c.users.insertOne(user);
    const shipment = await createShipment(user, {
      title: "Invite test", origin: "Mumbai", destination: "Hamburg", mode: "sea",
      incoterm: "FOB", cargo: "Test cargo", etd: new Date(), cutoff: new Date(),
      invoiceValue: null, freightRate: null, currency: "USD",
    });
    const context = { user, session: { uid: user._id, sid: null, exp: 1 }, member: null, role: user.role, shipment };
    const input = { email: "invitee@example.com", name: "Invited partner", org: "Invite Test", role: "forwarder" as const };
    const results = await Promise.all([invitePartner(context, input), invitePartner(context, input)]);
    expect(results[0].partner._id).toBe(results[1].partner._id);
    expect(results[0].delivery).toBe("link_only");
    expect(results[0].url).not.toBe(results[1].url);

    const link = await resolveMagicLink(new URL(results[0].url).pathname.split("/").at(-1)!);
    expect(link).toMatchObject({ shipmentId: shipment._id, userId: results[0].partner._id, role: "forwarder" });
    await expect(invitePartner(context, { ...input, role: "cha" })).rejects.toMatchObject({ status: 409 });
    expect(await c.members.countDocuments({ shipmentId: shipment._id, userId: results[0].partner._id })).toBe(1);
  });
});

describe("sign up", () => {
  const base = { name: "Neha Shah", org: "Shah Traders", role: "exporter", password: GOOD };

  it("creates an account that can sign in, and never takes over an existing email", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const made = await flows.signUp({ ...base, email: " New@Example.com ", ip: "198.51.100.1" });
    expect(made.ok).toBe(true);
    if (made.ok) expect(made.value).toMatchObject({ email: "new@example.com", role: "exporter" });
    expect((await flows.loginWithPassword({ email: "new@example.com", password: GOOD, ip })).ok).toBe(true);

    await makeUser("invited@example.com");
    const taken = await flows.signUp({ ...base, email: "invited@example.com", ip: "198.51.100.2" });
    expect(taken).toMatchObject({ ok: false, status: 409, error: flows.ACCOUNT_EXISTS_ERROR });
  }, 60_000);

  it("rejects admin, weak passwords and missing fields", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const cases = [
      { ...base, email: "a1@example.com", role: "admin" },
      { ...base, email: "a2@example.com", password: "short" },
      { ...base, email: "a3@example.com", name: "" },
      { ...base, email: "not-an-email" },
    ];
    for (const c of cases) expect((await flows.signUp({ ...c, ip: "198.51.100.3" })).ok).toBe(false);
  }, 60_000);

  it("throttles sign-ups per IP", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await flows.signUp({ ...base, email: `burst${i}@example.com`, ip: "198.51.100.9" }));
    expect(results.slice(0, 5).every((r) => r.ok)).toBe(true);
    expect(results[5]).toMatchObject({ ok: false, status: 429 });
  }, 60_000);
});
