import { beforeEach, describe, expect, it, vi } from "vitest";
import { rulesAnswer } from "@/agents/ask";
import type { MemberContext } from "@/lib/access";
import type { Role } from "@/lib/types";

const database = vi.hoisted(() => ({ cols: vi.fn() }));

vi.mock("@/lib/db", () => database);

const now = new Date("2026-12-12T09:00:00Z");

function memberContext(role: Role): MemberContext {
  return {
    user: { _id: "p1", name: "Demo partner", email: "demo@example.com", org: "Demo", role, createdAt: now },
    session: { uid: "p1", sid: null, exp: 1 },
    member: null,
    role,
    shipment: {
      _id: "s1",
      code: "SHP-2026-0042",
      title: "Cotton linens",
      origin: "Nhava Sheva",
      destination: "Rotterdam",
      cargo: "Cotton linens",
      mode: "sea",
      incoterm: "FOB",
      status: "active",
      etd: now,
      cutoff: now,
      currency: "USD",
      invoiceValue: 48500,
      freightRate: 940,
      health: { band: "red", score: 40, reasons: [], suggestedAction: null, updatedAt: now },
      createdAt: now,
      updatedAt: now,
      createdBy: "p1",
    },
  };
}

function collection(rows: object[]) {
  const cursor = { toArray: vi.fn().mockResolvedValue(rows) };
  return { find: vi.fn().mockReturnValue({ ...cursor, sort: vi.fn().mockReturnValue(cursor) }) };
}

const docs = [{ type: "commercial_invoice", currentVersion: 1 }, { type: "packing_list", currentVersion: 2 }];
const mismatch = {
  kind: "document_mismatch",
  title: "Gross weight mismatch",
  detail: "The invoice says 1,250 kg and the packing list says 1,180 kg. The exporter should upload a corrected version.",
};
const risk = { kind: "risk", title: "Cutoff is tomorrow", detail: "Clearance is still pending." };

function mockRoom(issues: object[], documents = docs) {
  const collections = {
    milestones: collection([]),
    tasks: collection([]),
    documents: collection(documents),
    issues: collection(issues),
  };
  database.cols.mockResolvedValue(collections);
  return collections;
}

describe("offline Ask ShipIt", () => {
  beforeEach(() => database.cols.mockReset());

  it("explains the Auditor evidence before considering the document list", async () => {
    const c = mockRoom([mismatch, risk]);
    const answer = await rulesAnswer(memberContext("exporter"), "Why do the invoice and packing list mismatch?");
    expect(answer).toContain("1,250 kg");
    expect(answer).toContain("1,180 kg");
    expect(answer).not.toContain("Cutoff is tomorrow");
    expect(c.issues.find).toHaveBeenCalledWith({ shipmentId: "s1", status: "open" });
  });

  it("reports the lack of an open mismatch without claiming the documents were verified", async () => {
    mockRoom([risk]);
    const answer = await rulesAnswer(memberContext("cha"), "Do the invoice and packing list match?");
    expect(answer).toBe("No open document mismatches are recorded for this shipment.");
  });

  it("identifies when the comparison documents are missing", async () => {
    mockRoom([], [docs[0]]);
    const answer = await rulesAnswer(memberContext("exporter"), "Any document discrepancies?");
    expect(answer).toContain("needs both the commercial invoice and packing list");
  });

  it("keeps usual document inventory questions on the document list", async () => {
    mockRoom([mismatch]);
    const answer = await rulesAnswer(memberContext("forwarder"), "Which documents are on file?");
    expect(answer).toBe("Documents on file: Commercial invoice (v1), Packing list (v2).");
  });

  it("redacts restricted values from evidence for transporters", async () => {
    mockRoom([
      { ...mismatch, detail: `${mismatch.detail} Invoice value $48,500. Freight rate $940.` },
      { ...mismatch, field: "invoice_value", detail: "The proposed invoice value is $49,000." },
    ]);
    const answer = await rulesAnswer(memberContext("transporter"), "What are the mismatches?");
    expect(answer).toContain("1,250 kg");
    expect(answer).not.toMatch(/48,500|940|49,000/);
  });
});
