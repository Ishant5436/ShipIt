import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { compareFields, mismatchTitle, staleMismatchIssues } from "../src/agents/rules";
import type { ExtractedFields } from "../src/lib/types";

const base: ExtractedFields = { consignee: "Van Dijk Home BV", hs_code: "630231", incoterm: "FOB", package_count: 120, net_weight_kg: 1130 };
const inv = (gross: number | null): ExtractedFields => ({ ...base, gross_weight_kg: gross, invoice_value: 48500 });
const pkg = (gross: number | null): ExtractedFields => ({ ...base, gross_weight_kg: gross });
const issue = { id: "i1", title: "Gross weight mismatch: invoice 1,250 kg vs packing list 1,180 kg", source: "agent:auditor", field: "gross_weight_kg" };

describe("staleMismatchIssues", () => {
  it("closes a mismatch once both documents agree", () => {
    expect(staleMismatchIssues([issue], { status: "done", fields: inv(1250) }, { status: "done", fields: pkg(1250) })).toEqual([
      { id: "i1", field: "gross_weight_kg", reason: "fixed" },
    ]);
  });

  it("keeps it open while the same disagreement stands", () => {
    expect(staleMismatchIssues([issue], { status: "done", fields: inv(1250) }, { status: "done", fields: pkg(1180) })).toEqual([]);
  });

  it("marks it superseded when the figures change but still differ", () => {
    expect(staleMismatchIssues([issue], { status: "done", fields: inv(1250) }, { status: "done", fields: pkg(1200) })).toEqual([
      { id: "i1", field: "gross_weight_kg", reason: "superseded" },
    ]);
  });

  it("keeps packing list and bill of lading issues apart", () => {
    const blIssue = { id: "b1", title: "Gross weight mismatch: invoice 1,250 kg vs bill of lading 1,180 kg", source: "agent:auditor", field: "gross_weight_kg", against: "bill_of_lading" };
    const agree = { status: "done", fields: pkg(1250) };
    // The packing list now agrees: only the packing list issue closes.
    expect(staleMismatchIssues([issue, blIssue], { status: "done", fields: inv(1250) }, agree, "packing_list")).toEqual([
      { id: "i1", field: "gross_weight_kg", reason: "fixed" },
    ]);
    // The bill of lading now agrees: only its issue closes.
    expect(staleMismatchIssues([issue, blIssue], { status: "done", fields: inv(1250) }, agree, "bill_of_lading")).toEqual([
      { id: "b1", field: "gross_weight_kg", reason: "fixed" },
    ]);
    // Same disagreement on the bill of lading: its issue stays open.
    expect(staleMismatchIssues([blIssue], { status: "done", fields: inv(1250) }, { status: "done", fields: pkg(1180) }, "bill_of_lading")).toEqual([]);
  });

  it("keeps shipping bill issues apart from the other pairs too", () => {
    const sbIssue = { id: "s1", title: "Gross weight mismatch: invoice 1,250 kg vs shipping bill 1,180 kg", source: "agent:auditor", field: "gross_weight_kg", against: "shipping_bill" };
    const blIssue = { id: "b1", title: "Gross weight mismatch: invoice 1,250 kg vs bill of lading 1,180 kg", source: "agent:auditor", field: "gross_weight_kg", against: "bill_of_lading" };
    const agree = { status: "done", fields: pkg(1250) };
    expect(staleMismatchIssues([issue, sbIssue, blIssue], { status: "done", fields: inv(1250) }, agree, "shipping_bill")).toEqual([
      { id: "s1", field: "gross_weight_kg", reason: "fixed" },
    ]);
    const [m] = compareFields(inv(3480), { ...base, gross_weight_kg: 3520 });
    expect(mismatchTitle(m, "shipping_bill")).toBe("Gross weight mismatch: invoice 3,480 kg vs shipping bill 3,520 kg");
  });

  it("names the bill of lading in its issue titles", () => {
    const [m] = compareFields(inv(3480), { ...base, gross_weight_kg: 3520 });
    expect(mismatchTitle(m, "bill_of_lading")).toBe("Gross weight mismatch: invoice 3,480 kg vs bill of lading 3,520 kg");
    expect(mismatchTitle(m)).toBe("Gross weight mismatch: invoice 3,480 kg vs packing list 3,520 kg");
  });

  it("never closes on an empty or unreviewed extraction (the offline trap)", () => {
    expect(staleMismatchIssues([issue], { status: "done", fields: inv(1250) }, { status: "needs_review", fields: {} })).toEqual([]);
    expect(staleMismatchIssues([issue], { status: "done", fields: inv(1250) }, { status: "done", fields: {} })).toEqual([]);
    expect(staleMismatchIssues([issue], { status: "done", fields: inv(1250) }, { status: "done", fields: pkg(null) })).toEqual([]);
  });

  it("never touches issues a person raised", () => {
    const human = { ...issue, source: "user-123" };
    expect(staleMismatchIssues([human], { status: "done", fields: inv(1250) }, { status: "done", fields: pkg(1250) })).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Integration: upload v2, confirm its fields, the issue closes         */
/* ------------------------------------------------------------------ */

process.env.MONGODB_DB = "shipit_mismatch_test";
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

describe("mismatch loop end to end", () => {
  it("reads all current documents in three queries and skips duplicate reports", async ctx => {
    if (!mongoUp) ctx.skip();
    const { Collection } = await import("mongodb");
    const { compareDocuments } = await import("../src/agents/auditor");
    const { COMPARED_WITH_INVOICE } = await import("../src/agents/rules");
    const c = await db.cols();
    const shipmentId = db.newId();
    const now = new Date();
    const types = ["commercial_invoice", ...COMPARED_WITH_INVOICE] as const;
    for (const type of types) {
      const documentId = db.newId();
      await c.documents.insertOne({
        _id: documentId, type, name: type, shipmentId, currentVersion: 2, uploadedBy: "test", createdAt: now, updatedAt: now,
      });
      for (const version of [1, 2]) {
        await c.versions.insertOne({
          _id: db.newId(), documentId, shipmentId, version, storageKey: "unused", fileName: type, size: 1,
          mimeType: "application/pdf", uploadedBy: "test", createdAt: now, extraction_status: "done",
          extracted_fields: pkg(version === 1 ? 999 : type === "commercial_invoice" ? 1250 : 1180),
          extraction_confidence: null, approval: { status: "approved", by: null, at: null, note: null },
        });
      }
    }
    const raised = await Promise.all(Array.from({ length: 4 }, () => compareDocuments(shipmentId)));
    expect(raised.reduce((sum, n) => sum + n, 0)).toBe(COMPARED_WITH_INVOICE.length);
    const reads = vi.spyOn(Collection.prototype, "find");
    try {
      expect(await compareDocuments(shipmentId)).toBe(0);
      expect(reads).toHaveBeenCalledTimes(3);
    } finally {
      reads.mockRestore();
    }
    expect(await c.issues.countDocuments({ shipmentId, status: "open" })).toBe(COMPARED_WITH_INVOICE.length);
    expect(await c.messages.countDocuments({ shipmentId })).toBe(COMPARED_WITH_INVOICE.length);
  });

  it("blocks customs until the mismatch is rechecked and a rejected shipping bill is replaced", async (ctx) => {
    if (!mongoUp) ctx.skip();
    const { runAuditor } = await import("../src/agents/auditor");
    const { runRisk } = await import("../src/agents/risk");
    const c = await db.cols();
    const now = new Date();
    const exporter = { _id: db.newId(), name: "Asha Test", email: "asha@test.example", org: "AT", role: "exporter" as const, createdAt: now };
    const broker = { _id: db.newId(), name: "Broker Test", email: "broker@test.example", org: "BT", role: "cha" as const, createdAt: now };
    await c.users.insertMany([exporter, broker]);
    const s = await ops.createShipment(exporter, {
      title: "Test",
      origin: "Nhava Sheva (INNSA)",
      destination: "Rotterdam (NLRTM)",
      mode: "sea",
      incoterm: "FOB",
      cargo: "Linen",
      etd: new Date(now.getTime() + 96 * 3600_000),
      cutoff: new Date(now.getTime() + 72 * 3600_000),
      invoiceValue: 48500,
      freightRate: 2150,
      currency: "USD",
    });
    const ctxA = { user: exporter, session: { uid: exporter._id, sid: null, exp: 0 }, member: null, role: "exporter" as const, shipment: s };
    const member = { _id: db.newId(), userId: broker._id, shipmentId: s._id, role: "cha" as const, addedBy: exporter._id, createdAt: now };
    await c.members.insertOne(member);
    const ctxB = { user: broker, session: { uid: broker._id, sid: s._id, exp: 0 }, member, role: "cha" as const, shipment: s };
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    for (const key of ["booking_confirmed", "picked_up", "gate_in"]) await ops.completeMilestone(ctxA, key, null);

    const i1 = await ops.uploadDocument(ctxA, { type: "commercial_invoice", fileName: "inv.pdf", mimeType: "application/pdf", bytes: pdf, extracted: inv(1250) });
    const p1 = await ops.uploadDocument(ctxA, { type: "packing_list", fileName: "pl.pdf", mimeType: "application/pdf", bytes: pdf, extracted: pkg(1180) });
    const bill = await ops.uploadDocument(ctxB, { type: "shipping_bill", fileName: "bill.pdf", mimeType: "application/pdf", bytes: pdf });
    await runAuditor(s._id, i1.version._id);
    await runAuditor(s._id, p1.version._id);
    await runRisk(s._id);
    const open = await c.issues.findOne({ shipmentId: s._id, status: "open", kind: "document_mismatch" });
    expect(open?.field).toBe("gross_weight_kg");
    const before = (await c.shipments.findOne({ _id: s._id }))!.health.score;
    const { getRoom } = await import("../src/server/room");
    const room = await getRoom(ctxB);
    expect(room.can.milestoneKeys).not.toContain("customs_cleared");
    expect(room.nextActions[0]?.title).toBe("Hold customs clearance");
    await expect(ops.completeMilestone(ctxB, "customs_cleared", null)).rejects.toThrow(/document mismatch/);
    await expect(ops.resolveIssue(ctxA, open!._id)).rejects.toThrow(/Auditor/);

    // Corrected packing list arrives with no extracted fields (offline mode): needs review, nothing closes yet.
    const p2 = await ops.uploadDocument(ctxA, { type: "packing_list", fileName: "pl-v2.pdf", mimeType: "application/pdf", bytes: pdf });
    await runAuditor(s._id, p2.version._id);
    expect((await c.issues.findOne({ _id: open!._id }))?.status).toBe("open");
    expect(await c.tasks.findOne({ shipmentId: s._id, refId: p2.version._id, status: "open" })).not.toBeNull();

    // The exporter confirms the corrected figures: issue resolved, review task closed, health up.
    await ops.reviewExtraction(ctxA, p2.version._id, pkg(1250));
    await runAuditor(s._id, p2.version._id);
    await runRisk(s._id);
    const after = await c.issues.findOne({ _id: open!._id });
    expect(after?.status).toBe("resolved");
    expect(after?.resolvedBy).toBe("agent:auditor");
    expect(await c.tasks.findOne({ shipmentId: s._id, refId: p2.version._id, status: "open" })).toBeNull();
    expect((await c.shipments.findOne({ _id: s._id }))!.health.score).toBeGreaterThan(before);
    const msg = await c.messages.findOne({ shipmentId: s._id, body: /^Resolved: Gross weight now matches/ });
    expect(msg).not.toBeNull();
    // NFR-07: the review audit lists field names, never values.
    const ev = await c.audit.findOne({ shipmentId: s._id, action: "document.fields_reviewed" });
    expect(JSON.stringify(ev?.detail)).not.toContain("1250");

    await ops.decideVersion(ctxA, bill.version._id, "rejected", "Replace the incorrect reference");
    await expect(ops.completeMilestone(ctxB, "customs_cleared", null)).rejects.toThrow(/rejected Shipping bill/);
    const { loadFlowFacts } = await import("../src/server/inbox");
    expect((await loadFlowFacts([s._id])).get(s._id)?.rejectedDocTypes).toContain("shipping_bill");
    await ops.uploadDocument(ctxB, { type: "shipping_bill", fileName: "bill-v2.pdf", mimeType: "application/pdf", bytes: pdf });
    expect((await getRoom(ctxB)).can.milestoneKeys).toContain("customs_cleared");
    await expect(ops.completeMilestone(ctxB, "customs_cleared", null)).resolves.toMatchObject({ status: "done", doneBy: broker._id });
  }, 60_000);
});
