import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { User } from "@/lib/types";

process.env.MONGODB_DB = "shipit_services_test";
process.env.SHIPIT_DISPATCH = "off";

const exporter: User = { _id: "exporter", role: "exporter", name: "Sender", org: "Export", email: "a@example.com", createdAt: new Date() };
const session = { uid: exporter._id, exp: 0, sid: null };
vi.mock("@/lib/auth", () => ({ getSessionUser: async () => ({ user: exporter, session }) }));

let db: typeof import("@/lib/db");
let online = false;
beforeAll(async () => {
  db = await import("@/lib/db");
  try {
    await db.getDb();
    online = true;
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "MongoServerSelectionError") throw err;
  }
}, 15_000);
afterAll(async () => {
  if (online) await (await db.getDb()).dropDatabase();
  await db.closeDb();
});

it("keeps verification on unchanged saves and requires a fresh review after editing", async ctx => {
  if (!online) ctx.skip();
  const { handleService, directory } = await import("@/server/services");
  const { listingStatus, rankProviders } = await import("@/lib/services");
  const c = await db.cols();
  const provider: User = { ...exporter, _id: db.newId(), role: "warehouse", org: "Fresh Storage" };
  const admin: User = { ...exporter, _id: db.newId(), role: "admin" };
  const profile = { action: "list" as const, coverage: "Mundra", specialties: "Cold storage", modes: ["road" as const, "sea" as const] };
  const listing = async () => (await c.providers.findOne({ _id: provider._id }))!;
  const verified = async () => rankProviders(await directory(), "storage", undefined, { verified: true }).some(p => p._id === provider._id);
  await handleService(provider, profile);
  const revision = (await listing()).revision;
  const approve = { action: "verify" as const, providerId: provider._id, verified: true, revision };
  expect(revision).toBeTruthy();
  expect(listingStatus(await listing())).toBe("Pending review");
  await expect(handleService(provider, approve)).rejects.toMatchObject({ status: 403 });
  await expect(handleService(exporter, approve)).rejects.toMatchObject({ status: 403 });
  await handleService(admin, approve);
  await handleService(provider, { ...profile, modes: ["sea", "road"] });
  expect(await listing()).toMatchObject({ verified: true, revision });
  expect(await verified()).toBe(true);
  await handleService(admin, { ...approve, verified: false });
  expect(listingStatus(await listing())).toBe("Verification revoked");
  expect(await verified()).toBe(false);
  expect(await c.notifications.countDocuments({ userId: provider._id, href: "/services#my-listing" })).toBe(2);
  await handleService(admin, approve);
  await handleService(provider, { ...profile, coverage: "Mumbai" });
  expect(listingStatus(await listing())).toBe("Pending review");
  await expect(handleService(admin, approve)).rejects.toMatchObject({ status: 409 });
  await expect(handleService(admin, { ...approve, revision: undefined })).rejects.toMatchObject({ status: 409 });
  expect(await verified()).toBe(false);
  await handleService(admin, { ...approve, revision: (await listing()).revision });
  expect(await verified()).toBe(true);
  await handleService(provider, { action: "unlist" });
  await expect(handleService(admin, approve)).rejects.toMatchObject({ status: 404 });
  expect(await listing()).toBeNull();
});

it("accepts a legacy review only while the original listing still exists", async ctx => {
  if (!online) ctx.skip();
  const { handleService } = await import("@/server/services");
  const c = await db.cols();
  const admin: User = { ...exporter, _id: db.newId(), role: "admin" };
  const provider: User = { ...exporter, _id: db.newId(), role: "shipping_line" };
  const fields = { coverage: "Dubai", specialties: "Cargo", modes: ["sea" as const] };
  await c.providers.insertOne({ ...fields, _id: provider._id, role: "shipping_line", org: provider.org, verified: false });
  const approve = { action: "verify" as const, providerId: provider._id, verified: true };
  await handleService(admin, approve);
  await handleService(provider, { action: "unlist" });
  await handleService(provider, { action: "list", ...fields });
  await expect(handleService(admin, approve)).rejects.toMatchObject({ status: 409 });
  await expect(handleService(provider, { action: "list", ...fields, modes: ["air"] })).rejects.toMatchObject({ status: 400 });
});

it("awards one bid under contention and lets only the assigned partner acknowledge once", async (ctx) => {
  if (!online) ctx.skip();
  const { handleService } = await import("@/server/services");
  const { createShipment, createTask, userActor, acknowledgeTask } = await import("@/lib/ops");
  const c = await db.cols();
  const providers = ["first", "second"].map((name): User => ({
    ...exporter, _id: name, org: name, email: name + "@example.com", role: "warehouse",
  }));
  await c.users.insertMany([exporter, ...providers]);
  const shipment = await createShipment(exporter, {
    origin: "Mundra", destination: "Dubai", mode: "sea", incoterm: "FOB", title: "Textiles", cargo: "Linen",
    cutoff: new Date(), etd: new Date(), currency: "USD", freightRate: null, invoiceValue: null,
  });
  const shipmentId = shipment._id;
  for (const p of providers) {
    await handleService(p, { action: "list", coverage: "Dubai", modes: ["sea"], specialties: "Storage" });
  }
  await handleService(exporter, {
    action: "request", shipmentId, service: "storage", brief: "One week", providers: providers.map(p => p._id),
  });
  const id = (await c.requests.findOne({ shipmentId }))!._id;
  for (const p of providers) await handleService(p, { action: "quote", id, amount: 100, note: "" });
  expect(await c.members.countDocuments({ shipmentId })).toBe(1);
  const outcomes = await Promise.allSettled(providers.map(p => handleService(exporter, { action: "award", id, providerId: p._id })));
  expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1);
  const winner = (await c.requests.findOne({ _id: id }))!.winner;
  const members = await c.members.find({ shipmentId, role: "warehouse" }).toArray();
  expect(members.map(m => m.userId)).toEqual([winner]);
  const task = await createTask(shipmentId, userActor(exporter), { title: "Count cartons", assigneeId: winner, assigneeRole: "warehouse" });
  const run = (user: User) => acknowledgeTask({ user, session: { ...session, uid: user._id }, member: null, role: user.role, shipment }, task._id);
  await expect(run(providers.find(p => p._id !== winner)!)).rejects.toMatchObject({ status: 409 });
  const chosen = providers.find(p => p._id === winner)!;
  await run(chosen);
  await expect(run(chosen)).rejects.toMatchObject({ status: 409 });
  expect(await c.tasks.findOne({ _id: task._id })).toMatchObject({ status: "open", acknowledgedBy: winner });
}, 15_000);

it("limits guest summaries to document labels, versions, approvals and issue counts", async ctx => {
  if (!online) ctx.skip();
  const { getGuestChat } = await import("@/server/guest-chat");
  const { createShipment, userActor, flagIssue, uploadDocument } = await import("@/lib/ops");
  const shipment = await createShipment(exporter, {
    origin: "Mumbai", destination: "Dubai", mode: "sea", incoterm: "FOB", title: "Cotton", cargo: "Fabric",
    cutoff: new Date(), etd: new Date(), currency: "USD", freightRate: 8800, invoiceValue: 24750,
  });
  await uploadDocument({ shipment, user: exporter, session, member: null, role: "exporter" }, {
    type: "commercial_invoice", fileName: "private-invoice.pdf", bytes: new Uint8Array([1]), mimeType: "application/pdf",
    extracted: { invoice_value: 24750, consignee: "Private consignee" },
  });
  await flagIssue(shipment._id, userActor(exporter), {
    kind: "document_mismatch", severity: "high", title: "Internal mismatch", detail: "Restricted detail",
  });
  const guest = { ...exporter, _id: "visitor", name: "Visitor" };
  const view = await getGuestChat({ kind: "guest", user: guest, shipment, session: { ...session, uid: guest._id } });
  expect(view.checklist).toEqual([{ label: "Commercial invoice", version: 1, approval: "pending" }]);
  expect(view.checks).toEqual({ open: 1, high: 1, mismatches: 1 });
  expect(JSON.stringify(view)).not.toMatch(/private-invoice|Private consignee|Internal mismatch|Restricted detail|invoiceValue|freightRate/);
});

const fixture = async (mode: "air" | "road" | "sea" = "sea") => {
  const { createShipment } = await import("@/lib/ops");
  const shipment = await createShipment(exporter, {
    origin: "Mundra", destination: "Dubai", mode, incoterm: "FOB", title: "Textiles", cargo: "Linen",
    cutoff: new Date(), etd: new Date(), currency: "USD", freightRate: null, invoiceValue: null,
  });
  return { shipment, user: exporter, role: exporter.role, member: null, session };
};

it("skips unchanged snapshots and refreshes on document writes", async ctx => {
  if (!online) ctx.skip();
  const { GET } = await import("@/app/api/shipments/[id]/route");
  const { uploadDocument } = await import("@/lib/ops");
  const room = await fixture();
  const id = room.shipment._id;
  const read = (revision = "") => GET(new Request("http://localhost/api/shipments/" + id + "?since=" + revision),
    { params: Promise.resolve({ id }) });
  const initial = await (await read()).json();
  expect(initial.revision).toBeTruthy();
  expect((await read(initial.revision)).status).toBe(204);
  await uploadDocument(room, { type: "shipping_instructions", fileName: "si.pdf", bytes: new Uint8Array([1]), mimeType: "application/pdf" });
  const next = await (await read(initial.revision)).json();
  expect(next.revision).not.toBe(initial.revision);
  expect(next.documents).toHaveLength(1);
  expect((await read(next.revision)).status).toBe(204);
});

it("keeps a named task and reminder out of a colleague's personal guidance", async ctx => {
  if (!online) ctx.skip();
  const { createTask, userActor, recordNudge } = await import("@/lib/ops");
  const { getRoom } = await import("@/server/room");
  const { inboxFor } = await import("@/server/inbox");
  const room = await fixture();
  const c = await db.cols();
  const { _id: shipmentId, title, code } = room.shipment;
  const role = "transporter";
  for (const userId of ["courierA", "courierB"]) {
    await c.members.insertOne({ _id: db.newId(), shipmentId, userId, role, createdAt: new Date(), addedBy: exporter._id });
  }
  const task = await createTask(shipmentId, userActor(exporter), { assigneeRole: role, assigneeId: "courierA", title: "Collect boxes" });
  const inbox = (id: string) => inboxFor([{ id: shipmentId, title, code, role }], id);
  expect(await inbox("courierA")).toContainEqual(expect.objectContaining({ ref: task._id }));
  expect(await inbox("courierB")).not.toContainEqual(expect.objectContaining({ ref: task._id }));
  const colleague = await getRoom({ ...room, user: { ...exporter, _id: "courierB", role }, role });
  expect(colleague.nextActions.some(a => a.ref === task._id)).toBe(false);
  await recordNudge(shipmentId, userActor(exporter), task._id, "Reminder");
  const alerts = await c.notifications.find({ shipmentId, kind: "nudge" }).toArray();
  expect(alerts.map(a => a.userId)).toEqual(["courierA"]);
});

it.for(["sea", "air", "road"] as const)("completes %s with the right transport document and blocks new uploads after closure", async (mode, ctx) => {
  if (!online) ctx.skip();
  const { completeMilestone, uploadDocument, flagIssue, resolveIssue, userActor } = await import("@/lib/ops");
  const { inboxFor } = await import("@/server/inbox");
  const { getRoom } = await import("@/server/room");
  const { nextTaskForMilestone } = await import("@/agents/rules");
  const room = await fixture(mode);
  const { _id: shipmentId, title, code } = room.shipment;
  const c = await db.cols();
  const rows = await c.milestones.find({ shipmentId }).sort({ order: 1 }).toArray();
  const transport = mode === "air" ? "air_waybill" : mode === "road" ? "road_waybill" : "bill_of_lading";
  const step = mode === "air" ? "awb_issued" : mode === "road" ? "road_waybill_issued" : "bl_issued";
  const steps = rows.map(m => ({ ...m, owner: m.ownerRole }));
  expect(steps.some(s => /vessel|at port$|^BL issued/.test(s.label))).toBe(mode === "sea");
  expect(nextTaskForMilestone("customs_cleared", steps)?.milestoneKey).toBe(mode === "sea" ? "loaded" : step);
  const file = { fileName: "file.pdf", bytes: new Uint8Array([1]), mimeType: "application/pdf" };
  for (const m of rows.slice(1)) {
    if (m.key === "customs_cleared" || m.key === step) {
      await expect(completeMilestone(room, m.key, null)).rejects.toMatchObject({ status: 409 });
      await uploadDocument({ ...room, role: m.ownerRole }, { ...file, type: m.key === step ? transport : "shipping_bill", extracted: { package_count: 1 } });
    }
    if (m.key === step) {
      const issue = await flagIssue(shipmentId, userActor(exporter), {
        title: "Weight", detail: "Recheck", severity: "high", kind: "document_mismatch", against: transport,
      });
      const inbox = await inboxFor([{ id: shipmentId, code, title, role: m.ownerRole }], "partner");
      const view = await getRoom({ ...room, role: m.ownerRole });
      expect(inbox[0]?.title).toMatch(/^Hold/);
      expect(view.nextActions[0]?.title).toBe(inbox[0].title);
      await expect(completeMilestone(room, step, null)).rejects.toMatchObject({ status: 409 });
      await resolveIssue(room, issue._id);
    }
    await completeMilestone({ ...room, role: m.ownerRole }, m.key, null);
  }
  const shipment = (await c.shipments.findOne({ _id: shipmentId }))!;
  expect(shipment.status).toBe("closed");
  expect((await getRoom({ ...room, shipment })).can.uploadTypes).toEqual([]);
  await expect(uploadDocument({ ...room, shipment }, { ...file, type: "other" })).rejects.toMatchObject({ status: 409 });
});

it.for([false, true])("settles only one freight offer across both workflows (race %s)", async (race, ctx) => {
  if (!online) ctx.skip();
  const { postQuote, acceptQuote } = await import("@/lib/ops");
  const { handleService } = await import("@/server/services");
  const { getRoom } = await import("@/server/room");
  const c = await db.cols();
  const room = await fixture();
  const shipmentId = room.shipment._id;
  const provider: User = { ...exporter, _id: db.newId(), role: "forwarder", org: "Forward" };
  await handleService(provider, { action: "list", coverage: "Mundra", modes: ["sea"], specialties: "Linen" });
  await handleService(exporter, { action: "request", shipmentId, service: "freight", brief: "Cargo", providers: [provider._id] });
  const id = (await c.requests.findOne({ shipmentId }))!._id;
  const validUntil = new Date(Date.now() + 86400000);
  await handleService(provider, { action: "quote", id, amount: 500, note: "", transitDays: 6, validUntil });
  const other = await postQuote({ ...room, role: "forwarder" }, {
    provider: "Other", currency: "USD", amount: 610, transitDays: 7, validUntil, note: null,
  });
  const award = () => handleService(exporter, { action: "award", id, providerId: provider._id });
  const results = await Promise.allSettled([award(), ...(race ? [acceptQuote(room, other._id)] : [])]);
  expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  const accepted = await c.quotes.find({ shipmentId, status: "accepted" }).toArray();
  expect(accepted).toHaveLength(1);
  const won = accepted[0].serviceRequestId === id;
  if (!race) {
    expect(won).toBe(true);
    await award();
  }
  expect((await c.requests.findOne({ shipmentId }))!.winner).toBe(won ? provider._id : null);
  expect(await c.members.countDocuments({ shipmentId, userId: provider._id })).toBe(won ? 1 : 0);
  const shipment = (await c.shipments.findOne({ _id: shipmentId }))!;
  expect(shipment.freightRate).toBe(won ? 500 : 610);
  const view = await getRoom({ ...room, shipment, user: provider, role: "forwarder" });
  expect(view.can.canPostQuote).toBe(false);
  expect(view.route.transitDays).toBe(won ? 6 : 7);
  expect(view.nextActions.some(a => a.kind === "quote")).toBe(false);
});

it("keeps the previous version on write failure and publishes the highest concurrent version", async ctx => {
  if (!online) ctx.skip();
  const { uploadDocument } = await import("@/lib/ops");
  const { Collection } = await import("mongodb");
  const room = await fixture();
  const c = await db.cols();
  const upload = (fileName: string) => uploadDocument(room, {
    fileName, bytes: new Uint8Array([1]), mimeType: "application/pdf", type: "packing_list",
  });
  const first = await upload("first.pdf");
  const original = Collection.prototype.insertOne;
  const versions = vi.spyOn(Collection.prototype, "insertOne");
  try {
    versions.mockImplementation(async function (this: InstanceType<typeof Collection>, doc, options) {
      if (this.collectionName === "document_versions") throw new Error("Version write failed");
      return original.call(this, doc, options);
    });
    await expect(upload("failed.pdf")).rejects.toThrow("Version write failed");
  } finally {
    versions.mockRestore();
  }
  expect(await c.documents.findOne({ _id: first.document._id })).toMatchObject({ currentVersion: 1, name: "first.pdf" });
  const batch = await Promise.all(["a.pdf", "b.pdf", "c.pdf"].map(upload));
  const latest = batch.map(x => x.version).sort((a, b) => b.version - a.version)[0];
  expect(new Set(batch.map(x => x.version.version)).size).toBe(3);
  expect(await c.documents.findOne({ _id: first.document._id })).toMatchObject({ currentVersion: latest.version, name: latest.fileName });
});

it("replays a CSV batch without duplicating identical rows or their milestones", async ctx => {
  if (!online) ctx.skip();
  const { POST } = await import("@/app/api/shipments/import/route");
  const { columns } = await import("@/server/integrations");
  const row = "Batch,Mundra,Dubai,sea,FOB,Cotton,2027-02-12T10:00:00Z,2027-02-10T10:00:00Z,USD";
  const body = [columns.join(","), row, row].join("\n");
  const run = async () => {
    const res = await POST(new Request("http://localhost/api/shipments/import", { method: "POST", body }));
    expect(res.status).toBe(201);
    return (await res.json()).codes as string[];
  };
  const first = await run();
  expect(new Set(first).size).toBe(2);
  expect(await run()).toEqual(first);
  const c = await db.cols();
  const ships = await c.shipments.find({ title: "Batch" }).toArray();
  expect(ships).toHaveLength(2);
  for (const ship of ships) expect(await c.milestones.countDocuments({ shipmentId: ship._id })).toBe(8);
});

it("recovers a partially created API shipment and rejects reuse with conflicting inputs", async ctx => {
  if (!online) ctx.skip();
  const { importShipment } = await import("@/server/integrations");
  const { Collection } = await import("mongodb");
  const c = await db.cols();
  const input = { origin: "Mundra", destination: "Dubai", mode: "air" as const, incoterm: "FOB", title: "Retry", cargo: "Boxes",
    cutoff: new Date(), etd: new Date(), currency: "USD", freightRate: null, invoiceValue: null };
  const key = "api:ABC";
  const failed = vi.spyOn(Collection.prototype, "bulkWrite").mockRejectedValueOnce(new Error("Interrupted"));
  try {
    await expect(importShipment(exporter, input, key)).rejects.toThrow("Interrupted");
  } finally {
    failed.mockRestore();
  }
  const results = await Promise.all([importShipment(exporter, input, key), importShipment(exporter, input, key)]);
  expect(results[0]._id).toBe(results[1]._id);
  expect(await c.shipments.countDocuments({ title: "Retry" })).toBe(1);
  expect(await c.audit.countDocuments({ shipmentId: results[0]._id, action: "shipment.created" })).toBe(1);
  await expect(importShipment(exporter, { ...input, origin: "Mumbai" }, key)).rejects.toMatchObject({ status: 409 });
});

it("leases queued webhook retries and keeps the original signed event identity", async ctx => {
  if (!online) ctx.skip();
  const { enqueueWebhook, retryWebhooks } = await import("@/lib/webhook");
  const c = await db.cols();
  const event = { _id: db.newId(), shipmentId: "s", at: new Date(), action: "shipment.created",
    actor: { type: "user" as const, id: "u", name: "Hidden" }, detail: { private: true } };
  const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValue(new Response(null, { status: 204 }));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", send);
  vi.stubEnv("SHIPIT_WEBHOOK_URL", "https://receiver.example/hooks");
  vi.stubEnv("SHIPIT_WEBHOOK_SECRET", "x".repeat(32));
  try {
    await enqueueWebhook(event);
    expect(await c.webhooks.findOne({ _id: event._id })).toMatchObject({ attempts: 1 });
    await c.webhooks.updateOne({ _id: event._id }, { $set: { nextAttempt: new Date(0) } });
    await Promise.all([retryWebhooks(), retryWebhooks()]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]?.body).toEqual(send.mock.calls[0][1]?.body);
    expect(send.mock.calls[1][1]?.body).not.toContain("private");
    expect(await c.webhooks.countDocuments({ _id: event._id })).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    warn.mockRestore();
  }
});

it("lets partners revise or withdraw quotes and requesters cancel or invite more", async ctx => {
  if (!online) ctx.skip();
  const { handleService } = await import("@/server/services");
  const { createShipment } = await import("@/lib/ops");
  const c = await db.cols();
  // requireMember reads the mocked session, which is always the shared exporter.
  const owner = exporter;
  const [a, b, late] = ["Alpha", "Beta", "Late"].map((org): User => ({ ...exporter, _id: db.newId(), org, email: org + "@example.com", role: "warehouse" }));
  await c.users.insertMany([a, b, late]);
  const shipment = await createShipment(owner, {
    origin: "Mundra", destination: "Jebel Ali", mode: "sea", incoterm: "FOB", title: "Rice", cargo: "Rice",
    cutoff: new Date(), etd: new Date(), currency: "USD", freightRate: null, invoiceValue: null,
  });
  for (const p of [a, b, late]) await handleService(p, { action: "list", coverage: "Jebel Ali", modes: ["sea"], specialties: "Dry" });
  await handleService(owner, { action: "request", shipmentId: shipment._id, service: "storage", brief: "Two weeks", providers: [a._id, b._id] });
  const id = (await c.requests.findOne({ shipmentId: shipment._id }))!._id;
  const bidOf = async (p: User) => (await c.requests.findOne({ _id: id }))!.bids.find(x => x.providerId === p._id)!;

  // A partner can withdraw only a sent quote, and a withdrawal is final.
  await expect(handleService(a, { action: "withdraw", id })).rejects.toMatchObject({ status: 409 });
  await handleService(a, { action: "quote", id, amount: 100, note: "" });
  expect(await handleService(a, { action: "quote", id, amount: 90, note: "Discount" })).toMatchObject({ message: "Quote updated." });
  expect(await bidOf(a)).toMatchObject({ status: "quoted", amount: 90, note: "Discount" });
  // Accepting the price the requester saw before the revision is refused.
  await expect(handleService(owner, { action: "award", id, providerId: a._id, amount: 100 })).rejects.toMatchObject({ status: 409 });
  await handleService(b, { action: "quote", id, amount: 120, note: "" });
  await handleService(b, { action: "withdraw", id });
  await expect(handleService(b, { action: "quote", id, amount: 80, note: "" })).rejects.toMatchObject({ status: 409 });
  await expect(handleService(owner, { action: "award", id, providerId: b._id })).rejects.toMatchObject({ status: 409 });

  // Only the requester invites, never a partner twice.
  await expect(handleService(a, { action: "invite", id, providers: [late._id] })).rejects.toMatchObject({ status: 403 });
  await expect(handleService(owner, { action: "invite", id, providers: [a._id] })).rejects.toMatchObject({ status: 409 });
  await handleService(owner, { action: "invite", id, providers: [late._id] });
  expect(await bidOf(late)).toMatchObject({ status: "invited" });
  expect(await c.notifications.countDocuments({ userId: late._id })).toBe(1);

  // Cancelling closes the request to every further action.
  await expect(handleService(a, { action: "cancel", id })).rejects.toMatchObject({ status: 403 });
  await handleService(owner, { action: "cancel", id });
  await expect(handleService(owner, { action: "cancel", id })).rejects.toMatchObject({ status: 409 });
  await expect(handleService(late, { action: "quote", id, amount: 70, note: "" })).rejects.toMatchObject({ status: 409 });
  await expect(handleService(owner, { action: "award", id, providerId: a._id, amount: 90 })).rejects.toMatchObject({ status: 409 });
  await expect(handleService(owner, { action: "invite", id, providers: [b._id] })).rejects.toMatchObject({ status: 409 });
  expect((await c.requests.findOne({ _id: id }))!.winner).toBeNull();
}, 15_000);
