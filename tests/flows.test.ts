import { describe, expect, it } from "vitest";
import {
  canAskReread,
  canUpload,
  milestoneBlocker,
  nextActions,
  rereadAllowed,
  uploadableTypes,
  wrongType,
  type FlowFacts,
  type FlowMilestone,
} from "../src/lib/flows";
import { MILESTONES, type DocType, type Role } from "../src/lib/types";

const now = new Date("2026-12-01T10:00:00Z");
const hours = (h: number) => new Date(now.getTime() + h * 3600_000);

/** Milestones with the first `done` of them completed. */
function milestones(done: number): FlowMilestone[] {
  return MILESTONES.map((m, order) => ({ key: m.key, label: m.label, order, ownerRole: m.owner, status: order < done ? "done" : "pending" }));
}

function facts(over: Partial<FlowFacts> = {}): FlowFacts {
  return {
    status: "active",
    milestones: milestones(2), // created + booking confirmed; next is "Cargo picked up"
    docTypesOnFile: ["commercial_invoice", "packing_list"],
    pendingApprovals: 0,
    tasks: [],
    issues: [],
    memberRoles: ["exporter", "forwarder", "cha", "transporter"],
    now,
    ...over,
  };
}

describe("document upload rights", () => {
  it("gives each role only its own documents, and everyone 'other'", () => {
    expect(uploadableTypes("exporter")).toEqual(["commercial_invoice", "packing_list", "certificate_of_origin", "shipping_instructions", "other"]);
    expect(uploadableTypes("forwarder")).toEqual(["bill_of_lading", "air_waybill", "shipping_instructions", "other"]);
    expect(uploadableTypes("cha")).toEqual(["shipping_bill", "other"]);
    expect(uploadableTypes("transporter")).toEqual(["road_waybill", "other"]);
    expect(canUpload("transporter", "commercial_invoice")).toBe(false);
    expect(canUpload("admin", "bill_of_lading")).toBe(true);
  });
});

describe("milestone order, ownership and document gates", () => {
  const docs: DocType[] = ["commercial_invoice", "packing_list"];

  it("lets the owner mark the next milestone", () => {
    expect(milestoneBlocker("transporter", "picked_up", milestones(2), docs)).toBeNull();
  });

  it("refuses milestones out of order, even for the exporter", () => {
    expect(milestoneBlocker("transporter", "gate_in", milestones(2), docs)).toMatch(/Waiting for "Cargo picked up"/);
    expect(milestoneBlocker("exporter", "bl_issued", milestones(2), docs)).toMatch(/Waiting for/);
  });

  it("refuses another partner's milestone but lets the exporter act for them", () => {
    expect(milestoneBlocker("forwarder", "picked_up", milestones(2), docs)).toMatch(/Transporter/);
    expect(milestoneBlocker("exporter", "picked_up", milestones(2), docs)).toBeNull();
  });

  it("needs the shipping bill before customs clearance and the BL before BL issued", () => {
    expect(milestoneBlocker("cha", "customs_cleared", milestones(4), docs)).toMatch(/Shipping bill/);
    expect(milestoneBlocker("cha", "customs_cleared", milestones(4), [...docs, "shipping_bill"])).toBeNull();
    expect(milestoneBlocker("forwarder", "bl_issued", milestones(6), docs)).toMatch(/Bill of lading/);
  });

  it("holds customs for an open mismatch or a rejected current shipping bill", () => {
    const customsDocs = [...docs, "shipping_bill" as const];
    expect(milestoneBlocker("cha", "customs_cleared", milestones(4), customsDocs, { hasOpenMismatch: true })).toMatch(/mismatch/);
    expect(milestoneBlocker("exporter", "customs_cleared", milestones(4), customsDocs, { hasOpenMismatch: true })).toMatch(/mismatch/);
    expect(milestoneBlocker("cha", "customs_cleared", milestones(4), customsDocs, { rejectedDocTypes: ["shipping_bill"] })).toMatch(/rejected Shipping bill/);
  });

  it("reports already-done milestones", () => {
    expect(milestoneBlocker("exporter", "created", milestones(2), docs)).toBe("Already done");
  });
});

describe("next actions per actor", () => {
  const first = (role: Role, f: FlowFacts) => nextActions(role, f)[0];

  it("transporter: mark pickup first, with the overdue pickup task alongside", () => {
    const f = facts({ tasks: [{ id: "t1", title: "Pick up cargo", assigneeRole: "transporter", status: "open", dueAt: hours(-3) }] });
    const acts = nextActions("transporter", f);
    expect(acts.map((a) => a.kind)).toEqual(["task", "milestone"]);
    expect(acts.every((a) => a.urgent)).toBe(true);
    expect(acts[1].title).toBe('Mark "Cargo picked up" done');
  });

  it("transporter: a task linked to the next milestone is folded into it, not listed twice", () => {
    const f = facts({
      tasks: [{ id: "t1", title: "Pick up cargo", assigneeRole: "transporter", status: "open", dueAt: hours(-3), milestoneKey: "picked_up" }],
    });
    const acts = nextActions("transporter", f);
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ kind: "milestone", title: 'Mark "Cargo picked up" done', urgent: true });
    expect(acts[0].detail).toMatch(/Pick up cargo is overdue/);
  });

  it("exporter: proposed changes and mismatches before routine approvals", () => {
    const f = facts({
      pendingApprovals: 2,
      issues: [
        { id: "i1", title: "Gross weight mismatch", severity: "high", status: "open", kind: "document_mismatch", proposalPending: false },
        { id: "i2", title: "Agent proposes a new cutoff", severity: "medium", status: "open", kind: "risk", proposalPending: true },
      ],
    });
    expect(nextActions("exporter", f).map((a) => a.kind)).toEqual(["change", "issue", "approve"]);
  });

  it("exporter: invite missing partners and upload required documents", () => {
    const f = facts({ memberRoles: ["exporter"], docTypesOnFile: [] });
    const kinds = nextActions("exporter", f).map((a) => a.kind);
    expect(kinds).toContain("invite");
    expect(kinds.filter((k) => k === "upload")).toHaveLength(2);
  });

  it("cha: upload the shipping bill before customs can be cleared", () => {
    const a = first("cha", facts({ milestones: milestones(4) }));
    expect(a).toMatchObject({ kind: "upload", title: "Upload the Shipping bill", section: "documents", urgent: true });
    const b = first("cha", facts({ milestones: milestones(4), docTypesOnFile: ["shipping_bill"] }));
    expect(b).toMatchObject({ kind: "milestone", title: 'Mark "Customs cleared" done' });
  });

  it("cha: sees the customs hold and replacement guidance instead of completing a blocked milestone", () => {
    const blocked = facts({
      milestones: milestones(4),
      docTypesOnFile: ["shipping_bill"],
      issues: [{ id: "i1", title: "Gross weight mismatch", severity: "high", status: "open", kind: "document_mismatch", proposalPending: false }],
    });
    expect(nextActions("cha", blocked).map((a) => a.kind)).toEqual(["issue"]);
    expect(first("cha", blocked).title).toBe("Hold customs clearance");
    expect(first("cha", { ...blocked, issues: [], rejectedDocTypes: ["shipping_bill"] })).toMatchObject({
      kind: "upload", title: "Replace the rejected Shipping bill", section: "documents",
    });
  });

  it("forwarder: an open invoice vs bill of lading mismatch holds the B/L, a packing list one does not", () => {
    const docs: DocType[] = ["commercial_invoice", "packing_list", "shipping_bill", "bill_of_lading"];
    expect(milestoneBlocker("forwarder", "bl_issued", milestones(6), docs, { hasOpenTransportMismatch: true })).toMatch(/bill of lading mismatch/);
    expect(milestoneBlocker("exporter", "bl_issued", milestones(6), docs, { hasOpenTransportMismatch: true })).toMatch(/bill of lading mismatch/);
    expect(milestoneBlocker("forwarder", "bl_issued", milestones(6), docs, { hasOpenMismatch: true })).toBeNull();
    expect(milestoneBlocker("forwarder", "bl_issued", milestones(6), docs)).toBeNull();

    const bl = { id: "b1", title: "Gross weight mismatch: invoice 3,480 kg vs bill of lading 3,520 kg", severity: "high" as const, status: "open" as const, kind: "document_mismatch", proposalPending: false, against: "bill_of_lading" };
    const held = facts({ milestones: milestones(6), docTypesOnFile: docs, issues: [bl] });
    expect(first("forwarder", held)).toMatchObject({ kind: "issue", title: "Hold the bill of lading", detail: bl.title, ref: "b1" });
    const pl = { ...bl, id: "p1", against: "packing_list" };
    expect(first("forwarder", facts({ milestones: milestones(6), docTypesOnFile: docs, issues: [pl] }))).toMatchObject({
      kind: "milestone", title: 'Mark "BL issued" done',
    });
  });

  it("cha: an open invoice vs shipping bill mismatch holds customs clearance", () => {
    const sb = { id: "s1", title: "Package count mismatch: invoice 120 vs shipping bill 118", severity: "medium" as const, status: "open" as const, kind: "document_mismatch", proposalPending: false, against: "shipping_bill" };
    const held = facts({ milestones: milestones(4), docTypesOnFile: ["shipping_bill"], issues: [sb] });
    expect(first("cha", held)).toMatchObject({ kind: "issue", title: "Hold customs clearance", detail: sb.title });
    expect(milestoneBlocker("cha", "customs_cleared", milestones(4), ["shipping_bill"], { hasOpenMismatch: true })).toMatch(/mismatch/);
  });

  it("forwarder with nothing due is told who the shipment is waiting on", () => {
    const a = first("forwarder", facts());
    expect(a.kind).toBe("wait");
    expect(a.detail).toMatch(/Cargo picked up.*Transporter/);
  });

  it("closed shipments have nothing left", () => {
    expect(first("transporter", facts({ status: "closed" })).kind).toBe("done");
  });

  it("never returns more than four actions", () => {
    const tasks = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, assigneeRole: "cha" as Role, status: "open" as const, dueAt: hours(i) }));
    expect(nextActions("cha", facts({ tasks })).length).toBe(4);
  });
});

describe("reading a document again", () => {
  const at = (min: number) => new Date(now.getTime() - min * 60_000);
  it("is offered after Needs review, a failed read, or a read cut off for 2+ minutes", () => {
    expect(rereadAllowed({ extraction_status: "needs_review", createdAt: at(0) }, now)).toBe(true);
    expect(rereadAllowed({ extraction_status: "failed", createdAt: at(0) }, now)).toBe(true);
    expect(rereadAllowed({ extraction_status: "pending", createdAt: at(30), readStartedAt: at(1) }, now)).toBe(false);
    expect(rereadAllowed({ extraction_status: "pending", createdAt: at(30), readStartedAt: at(3) }, now)).toBe(true);
    expect(rereadAllowed({ extraction_status: "pending", createdAt: at(5) }, now)).toBe(true);
    expect(rereadAllowed({ extraction_status: "done", createdAt: at(60) }, now)).toBe(false);
  });

  it("may be asked by the exporter or the role that uploads that type", () => {
    expect(canAskReread("exporter", "bill_of_lading")).toBe(true);
    expect(canAskReread("forwarder", "bill_of_lading")).toBe(true);
    expect(canAskReread("forwarder", "commercial_invoice")).toBe(false);
    expect(canAskReread("transporter", "other")).toBe(false);
  });

  it("flags a file read as another type, never for 'other'", () => {
    expect(wrongType("packing_list", "commercial_invoice")).toBe(true);
    expect(wrongType("packing_list", "packing_list")).toBe(false);
    expect(wrongType("packing_list", "other")).toBe(false);
    expect(wrongType("other", "commercial_invoice")).toBe(false);
    expect(wrongType("packing_list", null)).toBe(false);
  });
});
