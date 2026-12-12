import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role, Shipment, User } from "../src/lib/types";

process.env.MONGODB_DB = "shipit_notify_test";
process.env.SHIPIT_DISPATCH = "off";

type Db = typeof import("../src/lib/db");
type Ops = typeof import("../src/lib/ops");
type Notify = typeof import("../src/lib/notify");
let db: Db;
let ops: Ops;
let notify: Notify;
let mongoUp = true;

let s: Shipment;
const people: Record<string, User> = {};
const roleOf: Record<string, Role> = { asha: "exporter", farhan: "forwarder", kavita: "cha", ravi: "transporter" };
const ctxOf = (key: string) => ({
  user: people[key],
  session: { uid: people[key]._id, sid: null, exp: 0 },
  member: null,
  role: roleOf[key],
  shipment: s,
});
const inbox = async (key: string) => (await db.cols()).notifications.find({ userId: people[key]._id }).sort({ createdAt: 1 }).toArray();

beforeAll(async () => {
  db = await import("../src/lib/db");
  ops = await import("../src/lib/ops");
  notify = await import("../src/lib/notify");
  try {
    await (await db.getDb()).dropDatabase();
    await db.closeDb();
    const c = await db.cols();
    const t = new Date();
    for (const [key, name] of [["asha", "Asha Mehta"], ["farhan", "Farhan Shaikh"], ["kavita", "Kavita Rao"], ["ravi", "Ravi Kumar"]] as const) {
      people[key] = { _id: db.newId(), name, email: `${key}@n.example`, org: name, role: roleOf[key], createdAt: t };
      await c.users.insertOne(people[key]);
    }
    s = await ops.createShipment(people.asha, {
      title: "Linen",
      origin: "Nhava Sheva (INNSA)",
      destination: "Rotterdam (NLRTM)",
      mode: "sea",
      incoterm: "FOB",
      cargo: "Linen",
      etd: new Date(t.getTime() + 96 * 3600_000),
      cutoff: new Date(t.getTime() + 72 * 3600_000),
      invoiceValue: 48500,
      freightRate: 2150,
      currency: "USD",
    });
    for (const key of ["farhan", "kavita", "ravi"]) {
      await c.members.insertOne({ _id: db.newId(), shipmentId: s._id, userId: people[key]._id, role: roleOf[key], addedBy: people.asha._id, createdAt: t });
    }
  } catch {
    mongoUp = false;
  }
}, 30_000);

afterAll(async () => {
  if (mongoUp) await (await db.getDb()).dropDatabase();
  await db.closeDb();
});

describe("notifications", () => {
  it("redacts each copy for the recipient's role", async (ctx) => {
    if (!mongoUp) ctx.skip();
    await notify.notifyMembers(s._id, { roles: ["forwarder", "cha"] }, { kind: "issue", title: "Values", body: "Invoice 48,500 and freight 2,150" });
    const [fwd] = await inbox("farhan");
    const [cha] = await inbox("kavita");
    expect(fwd.body).toBe("Invoice [restricted] and freight 2,150"); // forwarder sees freight, not invoice
    expect(cha.body).toBe("Invoice 48,500 and freight [restricted]"); // CHA sees invoice, not freight
  });

  it("tells the next owner it is their turn, and never notifies the actor", async (ctx) => {
    if (!mongoUp) ctx.skip();
    await ops.completeMilestone(ctxOf("farhan"), "booking_confirmed", null);
    const ravi = await inbox("ravi");
    expect(ravi.some((n) => n.kind === "turn" && n.title.includes("Cargo picked up"))).toBe(true);
    expect((await inbox("farhan")).some((n) => n.kind === "turn")).toBe(false);
    expect((await inbox("asha")).some((n) => n.kind === "milestone")).toBe(true);
  });

  it("notifies the assigned role when a person creates a task", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const title = "Confirm the truck for pickup";
    await ops.createTask(s._id, ops.userActor(people.asha), { title, assigneeRole: "transporter" });
    expect((await inbox("ravi")).find((n) => n.kind === "task")).toMatchObject({ body: `Asha Mehta assigned: ${title}`, href: `/s/${s._id}` });
    expect((await inbox("farhan")).some((n) => n.kind === "task")).toBe(false);
    expect((await inbox("asha")).some((n) => n.kind === "task")).toBe(false);
  });

  it("delivers @mentions only to members of the shipment", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const c = await db.cols();
    const outsider = { _id: db.newId(), name: "Zed Outsider", email: "zed@n.example", org: "Z", role: "cha" as const, createdAt: new Date() };
    await c.users.insertOne(outsider);
    await ops.postMessage(s._id, { type: "user", id: people.asha._id, name: "Asha Mehta", role: "exporter" }, "@Ravi please confirm the truck. cc @zed");
    expect((await inbox("ravi")).some((n) => n.kind === "mention" && n.title === "Asha Mehta mentioned you")).toBe(true);
    expect(await c.notifications.countDocuments({ userId: outsider._id })).toBe(0);
  });

  it("quote notifications carry no amount", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const c = await db.cols();
    // Reopen booking for this check.
    await c.milestones.updateOne({ shipmentId: s._id, key: "booking_confirmed" }, { $set: { status: "pending" } });
    await ops.postQuote(ctxOf("farhan"), { provider: "MSC", amount: 1777, currency: "USD", transitDays: 20, validUntil: new Date(Date.now() + 3600_000), note: null });
    const q = (await inbox("asha")).find((n) => n.kind === "quote");
    expect(q).toBeTruthy();
    expect(JSON.stringify(q)).not.toMatch(/1777|1,777/);
  });

  it("builds a digest of next steps, and none for someone with nothing to do", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const { buildDigest } = await import("../src/server/digest");
    const d = await buildDigest(people.asha);
    expect(d?.subject).toMatch(/^ShipIt: /);
    expect(d?.text).toContain(s.code);
    const c = await db.cols();
    const idle = { _id: db.newId(), name: "Idle Person", email: "idle@n.example", org: "I", role: "forwarder" as const, createdAt: new Date() };
    await c.users.insertOne(idle);
    expect(await buildDigest(idle)).toBeNull();
  });
});
