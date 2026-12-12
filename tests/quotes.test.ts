import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nextActions, type FlowFacts } from "../src/lib/flows";
import { MILESTONES, type Role } from "../src/lib/types";

const now = new Date("2026-12-01T10:00:00Z");
const later = new Date(now.getTime() + 24 * 3600_000);
const earlier = new Date(now.getTime() - 3600_000);

function facts(quotes: FlowFacts["quotes"], bookingDone = false): FlowFacts {
  return {
    status: "active",
    milestones: MILESTONES.map((m, order) => ({
      key: m.key,
      label: m.label,
      order,
      ownerRole: m.owner as Role,
      status: order === 0 || (bookingDone && order === 1) ? "done" : "pending",
    })),
    docTypesOnFile: ["commercial_invoice", "packing_list"],
    pendingApprovals: 0,
    tasks: [],
    issues: [],
    memberRoles: ["exporter", "forwarder", "cha", "transporter"],
    quotes,
    now,
  };
}
const kinds = (role: Role, f: FlowFacts) => nextActions(role, f).map((a) => a.kind);

describe("quote guidance", () => {
  it("asks the forwarder to quote while booking is open and nothing is live", () => {
    expect(kinds("forwarder", facts([]))).toContain("quote");
    expect(kinds("forwarder", facts([{ status: "open", validUntil: earlier }]))).toContain("quote"); // only an expired one
  });

  it("asks the exporter to choose once a live quote exists, and stops after acceptance", () => {
    expect(kinds("exporter", facts([{ status: "open", validUntil: later }]))).toContain("quote");
    expect(kinds("exporter", facts([{ status: "accepted", validUntil: later }]))).not.toContain("quote");
  });

  it("says nothing about quotes after booking, or to roles that cannot see freight", () => {
    expect(kinds("exporter", facts([{ status: "open", validUntil: later }], true))).not.toContain("quote");
    expect(kinds("cha", facts([{ status: "open", validUntil: later }]))).not.toContain("quote");
    expect(kinds("transporter", facts([]))).not.toContain("quote");
  });
});

/* ------------------------------------------------------------------ */
/* Integration                                                         */
/* ------------------------------------------------------------------ */

process.env.MONGODB_DB = "shipit_quotes_test";
process.env.SHIPIT_DISPATCH = "off";

type Db = typeof import("../src/lib/db");
type Ops = typeof import("../src/lib/ops");
let db: Db;
let ops: Ops;
let mongoUp = true;

beforeAll(async () => {
  db = await import("../src/lib/db");
  ops = await import("../src/lib/ops");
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

describe("quotes end to end", () => {
  it("collects quotes, accepts one atomically, and keeps amounts away from other roles", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const { getRoom } = await import("../src/server/room");
    const c = await db.cols();
    const t = new Date();
    const mk = async (name: string, role: Role) => {
      const u = { _id: db.newId(), name, email: `${name.toLowerCase()}@q.example`, org: name, role, createdAt: t };
      await c.users.insertOne(u);
      return u;
    };
    const asha = await mk("Asha", "exporter");
    const farhan = await mk("Farhan", "forwarder");
    const kavita = await mk("Kavita", "cha");
    const s = await ops.createShipment(asha, {
      title: "Spices",
      origin: "Nhava Sheva (INNSA)",
      destination: "Jebel Ali (AEJEA)",
      mode: "sea",
      incoterm: "CIF",
      cargo: "Pepper",
      etd: new Date(t.getTime() + 200 * 3600_000),
      cutoff: new Date(t.getTime() + 150 * 3600_000),
      invoiceValue: 31750,
      freightRate: null,
      currency: "USD",
    });
    for (const [u, role] of [[farhan, "forwarder"], [kavita, "cha"]] as const) {
      await c.members.insertOne({ _id: db.newId(), shipmentId: s._id, userId: u._id, role, addedBy: asha._id, createdAt: t });
    }
    const ctxOf = (user: typeof asha, role: Role) => ({ user, session: { uid: user._id, sid: null, exp: 0 }, member: null, role, shipment: s });

    const q1 = await ops.postQuote(ctxOf(farhan, "forwarder"), { provider: "MSC", amount: 1180, currency: "USD", transitDays: 9, validUntil: new Date(t.getTime() + 3600_000), note: null });
    const q2 = await ops.postQuote(ctxOf(farhan, "forwarder"), { provider: "Hapag", amount: 1095, currency: "USD", transitDays: 12, validUntil: new Date(t.getTime() + 3600_000), note: null });
    await expect(ops.postQuote(ctxOf(kavita, "cha"), { provider: "X", amount: 1, currency: "USD", transitDays: 1, validUntil: new Date(t.getTime() + 3600_000), note: null })).rejects.toMatchObject({ status: 403 });

    // An expired quote cannot be accepted.
    await c.quotes.updateOne({ _id: q2._id }, { $set: { validUntil: new Date(t.getTime() - 1000) } });
    await expect(ops.acceptQuote(ctxOf(asha, "exporter"), q2._id)).rejects.toMatchObject({ status: 409 });

    await ops.acceptQuote(ctxOf(asha, "exporter"), q1._id);
    expect((await c.shipments.findOne({ _id: s._id }))?.freightRate).toBe(1180);
    expect((await c.quotes.findOne({ _id: q1._id }))?.status).toBe("accepted");
    expect((await c.quotes.findOne({ _id: q2._id }))?.status).toBe("declined");
    await expect(ops.acceptQuote(ctxOf(asha, "exporter"), q2._id)).rejects.toMatchObject({ status: 409 });

    // NFR-07: no amount in the activity feed, and a CHA's room has no quotes at all.
    const events = await c.audit.find({ shipmentId: s._id, action: /^quote\./ }).toArray();
    expect(events.length).toBe(3);
    expect(JSON.stringify(events)).not.toMatch(/1180|1095|1,180|1,095/);
    const fresh = (await c.shipments.findOne({ _id: s._id }))!;
    const chaRoom = await getRoom({ ...ctxOf(kavita, "cha"), shipment: fresh });
    expect(chaRoom.quotes).toEqual([]);
    expect(chaRoom.can.canSeeQuotes).toBe(false);
    expect(JSON.stringify(chaRoom)).not.toMatch(/1180|1,180|1095|1,095/);
    const fwdRoom = await getRoom({ ...ctxOf(farhan, "forwarder"), shipment: fresh });
    expect(fwdRoom.quotes.map((q) => q.amount).sort()).toEqual([1095, 1180]);

    // Once booking is confirmed, quotes close.
    await ops.completeMilestone({ ...ctxOf(farhan, "forwarder"), shipment: fresh }, "booking_confirmed", null);
    await expect(ops.postQuote(ctxOf(farhan, "forwarder"), { provider: "Late", amount: 999, currency: "USD", transitDays: 9, validUntil: new Date(t.getTime() + 3600_000), note: null })).rejects.toMatchObject({ status: 409 });
  }, 60_000);
});
