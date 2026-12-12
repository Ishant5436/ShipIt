import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * State transition tests for joining a shipment chat with a share code.
 *
 * The join logic in src/lib/room-codes.ts runs for real; only its storage and
 * side effects are replaced: MongoDB by a small in-memory store, audit and
 * realtime by recorders, and the session lookup by a switchable fake. That
 * makes every state and transition below run without a database.
 *
 * States of a person towards a room:   OUTSIDER -> GUEST -> REMOVED -> GUEST
 *                                       MEMBER (never becomes a guest)
 * States of a room's share code:       LIVE -> EXPIRED | ROTATED | REVOKED
 */

// ---------------------------------------------------------------- fake store
type Doc = Record<string, unknown> & { _id: string };

function matches(doc: Doc, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    const value = doc[key];
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const op = cond as Record<string, unknown>;
      if ("$gt" in op) return value instanceof Date && value > (op.$gt as Date);
      if ("$in" in op) return (op.$in as unknown[]).includes(value);
    }
    if (cond === null) return value === null || value === undefined;
    if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
    return value === cond;
  });
}

function update(doc: Doc, change: Record<string, Record<string, unknown>>) {
  for (const [k, v] of Object.entries(change.$set ?? {})) doc[k] = v;
  for (const [k, v] of Object.entries(change.$inc ?? {})) doc[k] = ((doc[k] as number) ?? 0) + (v as number);
}

class FakeCollection {
  docs: Doc[] = [];
  constructor(private unique: string[] = []) {}
  async findOne(filter: Record<string, unknown>, opts?: { sort?: Record<string, 1 | -1> }) {
    let rows = this.docs.filter((d) => matches(d, filter));
    const sort = opts?.sort && Object.entries(opts.sort)[0];
    if (sort) rows = [...rows].sort((a, b) => ((a[sort[0]] as Date) > (b[sort[0]] as Date) ? sort[1] : -sort[1]));
    return rows[0] ? { ...rows[0] } : null;
  }
  find(filter: Record<string, unknown>) {
    const rows = this.docs.filter((d) => matches(d, filter)).map((d) => ({ ...d }));
    const cursor = { sort: () => cursor, toArray: async () => rows };
    return cursor;
  }
  async insertOne(doc: Doc) {
    for (const key of this.unique) {
      if (this.docs.some((d) => d[key] === doc[key])) throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }
    this.docs.push({ ...doc });
    return { insertedId: doc._id };
  }
  async updateOne(filter: Record<string, unknown>, change: Record<string, Record<string, unknown>>) {
    const doc = this.docs.find((d) => matches(d, filter));
    if (doc) update(doc, change);
    return { modifiedCount: doc ? 1 : 0 };
  }
  async updateMany(filter: Record<string, unknown>, change: Record<string, Record<string, unknown>>) {
    const hits = this.docs.filter((d) => matches(d, filter));
    hits.forEach((d) => update(d, change));
    return { modifiedCount: hits.length };
  }
}

const store = {
  roomCodes: new FakeCollection(["code"]),
  members: new FakeCollection(),
  guests: new FakeCollection(),
  users: new FakeCollection(),
  shipments: new FakeCollection(),
};
let idSeq = 0;
const auditLog: Array<{ shipmentId: string | null; action: string; meta?: Record<string, unknown> }> = [];
const events: string[] = [];
const attempts = new Map<string, number>();
const fakeAuth: { user: Doc | null; session: { uid: string; sid: string | null; exp: number } | null } = { user: null, session: null };

vi.mock("../src/lib/db", () => ({ cols: async () => store, newId: () => `id-${++idSeq}` }));
vi.mock("../src/lib/audit", () => ({
  audit: async (shipmentId: string | null, _actor: unknown, action: string, meta?: Record<string, unknown>) => {
    auditLog.push({ shipmentId, action, meta });
  },
}));
vi.mock("../src/lib/realtime", () => ({ publish: async (_id: string, type: string) => void events.push(type) }));
vi.mock("../src/lib/security", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/security")>()),
  // Counts attempts per key like the real fixed-window limiter.
  rateLimit: async (key: string, limit: number) => {
    const count = (attempts.get(key) ?? 0) + 1;
    attempts.set(key, count);
    return { ok: count <= limit, count, retryAfterSec: count <= limit ? 0 : 600 };
  },
}));
vi.mock("../src/lib/access", () => {
  class HttpError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    HttpError,
    requireUser: async () => {
      if (!fakeAuth.user || !fakeAuth.session) throw new HttpError(401, "Sign in required");
      return { user: fakeAuth.user, session: fakeAuth.session };
    },
    requireMember: async (shipmentId: string) => {
      if (!fakeAuth.user || !fakeAuth.session) throw new HttpError(401, "Sign in required");
      const m = await store.members.findOne({ shipmentId, userId: fakeAuth.user._id });
      if (!m) throw new HttpError(403, "You are not part of this shipment");
      return { user: fakeAuth.user, session: fakeAuth.session, shipment: await store.shipments.findOne({ _id: shipmentId }), member: m, role: m.role };
    },
  };
});

const rc = await import("../src/lib/room-codes");
const { HttpError } = await import("../src/lib/access");

// ---------------------------------------------------------------- fixtures
const T0 = new Date("2026-12-12T10:00:00Z");
const at = (days: number) => new Date(T0.getTime() + days * 24 * 60 * 60 * 1000);
const SHIPMENT = "ship-1";
const exporter = { _id: "u-exporter", name: "Test Tester", email: "tester@example.com", role: "exporter" };
const transporter = { _id: "u-transporter", name: "Tara Transporter", email: "tara@example.com", role: "transporter" };
const forwarder = { _id: "u-forwarder", name: "Farhan Ali", email: "farhan@example.com", role: "forwarder" };
const full = (uid: string) => ({ uid, sid: null, exp: 9_999_999_999 });
const exporterCtx = () => ({ user: exporter, session: full(exporter._id), shipment: { _id: SHIPMENT, title: "Raw components" }, role: "exporter" });

async function expectHttp(p: Promise<unknown>, status: number, message?: RegExp) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, `expected HTTP ${status}`).toBeInstanceOf(HttpError);
  expect((err as InstanceType<typeof HttpError>).status).toBe(status);
  if (message) expect((err as Error).message).toMatch(message);
}

/** As the transporter: can they open the room's chat right now? */
async function transporterChat(): Promise<"member" | "guest" | number> {
  fakeAuth.user = transporter;
  fakeAuth.session = full(transporter._id);
  try {
    return (await rc.requireChatAccess(SHIPMENT)).kind;
  } catch (e) {
    return (e as InstanceType<typeof HttpError>).status;
  }
}

beforeEach(async () => {
  for (const c of Object.values(store)) c.docs = [];
  auditLog.length = 0;
  events.length = 0;
  attempts.clear();
  idSeq = 0;
  await store.shipments.insertOne({ _id: SHIPMENT, title: "Raw components", updatedAt: T0 });
  await store.members.insertOne({ _id: "m-1", shipmentId: SHIPMENT, userId: exporter._id, role: "exporter" });
  await store.members.insertOne({ _id: "m-2", shipmentId: SHIPMENT, userId: forwarder._id, role: "forwarder" });
  for (const u of [exporter, transporter, forwarder]) await store.users.insertOne(u);
});

const issue = (now = T0) => rc.rotateShareCode(exporterCtx() as never, now);
const join = (user: Doc, code: unknown, now = T0, sid: string | null = null) =>
  rc.joinWithCode(user as never, { uid: user._id, sid, exp: 9_999_999_999 }, code, "192.168.22.40", now);

// ---------------------------------------------------------------- person states
describe("join by code: a person's state towards the room", () => {
  it("OUTSIDER -> GUEST: a transporter from another device joins with a live code", async () => {
    const code = await issue();
    expect(await transporterChat()).toBe(403); // starts outside

    const res = await join(transporter, rc.formatCode(code.code).toLowerCase()); // "k7q-4mx" as typed
    expect(res).toEqual({ shipmentId: SHIPMENT, as: "guest", alreadyJoined: false });
    expect(await transporterChat()).toBe("guest");
    expect((await store.roomCodes.findOne({ _id: code._id }))?.uses).toBe(1);
    expect(auditLog.map((a) => a.action)).toContain("guest.joined");
    expect(events).toContain("guest.joined");
  });

  it("GUEST -> GUEST: joining again with the same code is idempotent", async () => {
    const code = await issue();
    await join(transporter, code.code);
    const again = await join(transporter, code.code);
    expect(again).toEqual({ shipmentId: SHIPMENT, as: "guest", alreadyJoined: true });
    expect(store.guests.docs).toHaveLength(1);
    expect((await store.roomCodes.findOne({ _id: code._id }))?.uses).toBe(1);
  });

  it("MEMBER stays MEMBER: a partner already in the room is just sent to it", async () => {
    const code = await issue();
    expect(await join(forwarder, code.code)).toEqual({ shipmentId: SHIPMENT, as: "member", alreadyJoined: true });
    expect(store.guests.docs).toHaveLength(0);
  });

  it("GUEST -> REMOVED: the exporter removes the guest and chat access ends", async () => {
    const code = await issue();
    await join(transporter, code.code);
    const guest = store.guests.docs[0];
    await rc.removeGuest(exporterCtx() as never, guest._id, at(1));
    expect(await transporterChat()).toBe(403);
    await expectHttp(rc.removeGuest(exporterCtx() as never, guest._id, at(1)), 404); // removing twice
  });

  it("REMOVED -x-> GUEST with the code they were removed under", async () => {
    const code = await issue();
    await join(transporter, code.code);
    await rc.removeGuest(exporterCtx() as never, store.guests.docs[0]._id, at(1));
    await expectHttp(join(transporter, code.code, at(1)), 403, /removed/);
    expect(await transporterChat()).toBe(403);
  });

  it("REMOVED -> GUEST with a new code from the exporter", async () => {
    const first = await issue();
    await join(transporter, first.code);
    await rc.removeGuest(exporterCtx() as never, store.guests.docs[0]._id, at(1));
    const second = await issue(at(2));
    expect(await join(transporter, second.code, at(2))).toEqual({ shipmentId: SHIPMENT, as: "guest", alreadyJoined: false });
    expect(store.guests.docs).toHaveLength(1); // same row brought back, not a duplicate
    expect(store.guests.docs[0]).toMatchObject({ removedAt: null, codeId: second._id });
    expect(await transporterChat()).toBe("guest");
  });

  it("OUTSIDER stays OUTSIDER while signed in through a one-room invite link", async () => {
    const code = await issue();
    await expectHttp(join(transporter, code.code, T0, "other-shipment"), 403, /invite link.*Sign in with your email and password/);
    expect(store.guests.docs).toHaveLength(0);
  });

  it("MEMBER on an invite link who enters their own room's code is sent to that room", async () => {
    const code = await issue();
    expect(await join(forwarder, code.code, T0, SHIPMENT)).toEqual({ shipmentId: SHIPMENT, as: "member", alreadyJoined: true });
    expect(store.guests.docs).toHaveLength(0);
  });

  it("MEMBER of another room on an invite link cannot use it to join this one", async () => {
    const code = await issue();
    await expectHttp(join(forwarder, code.code, T0, "other-shipment"), 403, /invite link/);
  });
});

// ---------------------------------------------------------------- code states
describe("join by code: the share code's state", () => {
  it("LIVE: only one live code per room, valid for 7 days", async () => {
    const code = await issue();
    expect(rc.isLive(code, T0)).toBe(true);
    expect(code.expiresAt).toEqual(at(rc.CODE_TTL_DAYS));
    expect((await rc.liveCode(SHIPMENT, T0))?._id).toBe(code._id);
  });

  it("LIVE -> EXPIRED: after 7 days the code no longer admits anyone", async () => {
    const code = await issue();
    await expectHttp(join(transporter, code.code, at(7)), 404, /not valid or has expired/);
    expect(await rc.liveCode(SHIPMENT, at(7))).toBeNull();
    expect(auditLog.at(-1)).toMatchObject({ action: "share_code.join_failed", meta: { reason: "expired" } });
  });

  it("LIVE -> ROTATED: the old code dies, the new one works", async () => {
    const old = await issue();
    const fresh = await issue(at(1));
    expect(fresh.code).not.toBe(old.code);
    await expectHttp(join(transporter, old.code, at(1)), 404);
    expect((await join(transporter, fresh.code, at(1))).as).toBe("guest");
    expect((await rc.liveCode(SHIPMENT, at(1)))?._id).toBe(fresh._id);
  });

  it("LIVE -> REVOKED: sharing turned off; guests already inside keep chat access", async () => {
    const code = await issue();
    await join(transporter, code.code);
    await rc.revokeShareCode(exporterCtx() as never, at(1));
    expect(events).toContain("share_code.revoked");
    await expectHttp(join({ ...transporter, _id: "u-late" }, code.code, at(1)), 404); // newcomers are refused
    expect(await transporterChat()).toBe("guest");
    expect(await rc.liveCode(SHIPMENT, at(1))).toBeNull();
  });

  it("REVOKED -> LIVE: issuing a code again re-opens sharing", async () => {
    await issue();
    await rc.revokeShareCode(exporterCtx() as never, at(1));
    const again = await issue(at(2));
    expect((await join(transporter, again.code, at(2))).alreadyJoined).toBe(false);
  });

  it("garbage and unknown codes are refused with the same message", async () => {
    await issue();
    for (const bad of ["", "K7Q4M", "K7Q4M0", { code: "x" }, "ZZZ-ZZZ"]) {
      await expectHttp(join(transporter, bad), 404, /not valid or has expired/);
    }
    expect(store.guests.docs).toHaveLength(0);
  });

  it("new codes only use characters that cannot be mistaken for each other", async () => {
    for (let i = 0; i < 40; i++) {
      const code = await issue(at(i / 100));
      expect(code.code).toMatch(/^[34679ACDEFHJKMNPRTWXY]{6}$/);
    }
  });

  it("a code is read the same however it is typed or pasted on the other device", async () => {
    const code = await issue();
    const shown = rc.formatCode(code.code); // e.g. "K7M-4TX", as the room shows it
    for (const typed of [shown, shown.toLowerCase(), shown.replace("-", " "), shown.replace("-", "\u2013"), ` ${shown}. `, code.code]) {
      expect((await join(transporter, typed)).shipmentId, typed).toBe(SHIPMENT);
    }
    expect(store.guests.docs).toHaveLength(1);
  });

  it("a live code issued before the new alphabet still admits people until it expires", async () => {
    await store.roomCodes.insertOne({ _id: "old-code", shipmentId: SHIPMENT, code: "QK999E", createdBy: exporter._id, createdAt: T0, expiresAt: at(7), revokedAt: null, uses: 0 });
    expect(await join(transporter, "qk9-99e")).toEqual({ shipmentId: SHIPMENT, as: "guest", alreadyJoined: false });
  });
});

// ---------------------------------------------------------------- limits and the second device
describe("join by code: limits and requests from another device", () => {
  it("the 11th attempt in 15 minutes is rate limited, even with a good code", async () => {
    const code = await issue();
    for (let i = 0; i < 10; i++) await expectHttp(join(transporter, "ZZZZZZ"), 404);
    await expectHttp(join(transporter, code.code), 429, /Too many attempts/);
  });

  it("the same-origin check accepts a laptop on the LAN and rejects other sites", async () => {
    const { assertSameOrigin } = await import("../src/lib/security");
    const lan = (origin: string) =>
      new Request("http://192.168.22.119:3000/api/join", { method: "POST", headers: { origin, host: "192.168.22.119:3000" } });
    expect(() => assertSameOrigin(lan("http://192.168.22.119:3000"))).not.toThrow();
    expect(() => assertSameOrigin(lan("https://evil.example"))).toThrow(/Cross-site/);
  });

  it("the dev server lets private-network devices load the app (next.config allowedDevOrigins)", async () => {
    const config = (await import("../next.config")).default;
    const patterns = config.allowedDevOrigins ?? [];
    // Same rule as Next.js: "*" is exactly one hostname label.
    const allowed = (host: string) =>
      patterns.some((p) => {
        const a = p.split("."),
          b = host.split(".");
        return a.length === b.length && a.every((label, i) => label === "*" || label === b[i]);
      });
    for (const host of ["192.168.22.119", "10.0.0.5", "172.20.1.9", "shipit-mac.local"]) expect(allowed(host), host).toBe(true);
    for (const host of ["8.8.8.8", "example.com", "172.32.0.1"]) expect(allowed(host), host).toBe(false);
  });
});
