import { describe, expect, it } from "vitest";
import { checkDocuments } from "../src/lib/doc-check";
import type { ExtractedFields } from "../src/lib/types";
import type { RoomDocument } from "../src/server/room";

function doc(type: RoomDocument["type"], fields: ExtractedFields | null, version = 1): RoomDocument {
  return {
    id: type,
    type,
    name: `${type}.pdf`,
    currentVersion: version,
    updatedAt: "2026-12-12T00:00:00.000Z",
    versions: [
      {
        id: `${type}-v${version}`,
        version,
        fileName: `${type}-v${version}.pdf`,
        mimeType: "application/pdf",
        size: 100,
        extractionStatus: "done",
        looksLike: null,
        canReread: false,
        extracted: fields,
        confidence: null,
        approval: { status: "pending", byName: null, at: null, note: null },
        uploadedByName: "Asha Mehta",
        createdAt: "2026-12-12T00:00:00.000Z",
      },
    ],
  };
}

const status = (r: ReturnType<typeof checkDocuments>, key: string) => r.checks.find((c) => c.key === key)?.status;

describe("checkDocuments", () => {
  const invoice = doc("commercial_invoice", { gross_weight_kg: 1250, net_weight_kg: 1130, package_count: 120, invoice_value: 48500 });
  const packing = doc("packing_list", { gross_weight_kg: 1180, net_weight_kg: 1130, package_count: 120, invoice_value: null });
  const bl = doc("bill_of_lading", { gross_weight_kg: 1180, net_weight_kg: null, package_count: 120, invoice_value: null });

  it("flags the planted gross weight mismatch across invoice, packing list and BL", () => {
    const r = checkDocuments([invoice, packing, bl], true);
    expect(r.sources.map((s) => s.type)).toEqual(["commercial_invoice", "packing_list", "bill_of_lading"]);
    expect(status(r, "gross_weight_kg")).toBe("mismatch");
    expect(r.checks.find((c) => c.key === "gross_weight_kg")?.cells.map((c) => c.value)).toEqual([1250, 1180, 1180]);
    expect(status(r, "package_count")).toBe("match");
    expect(status(r, "net_weight_kg")).toBe("match");
    expect(status(r, "invoice_value")).toBe("single");
  });

  it("uses the Auditor's consignee, HS prefix and Incoterm rules", () => {
    const a = doc("commercial_invoice", { consignee: "ACME  Trading", hs_code: "6302.31.10", incoterm: "FOB" });
    const b = doc("packing_list", { consignee: " acme trading ", hs_code: "63023199", incoterm: "CIF" });
    const result = checkDocuments([a, b], true);
    expect(status(result, "consignee")).toBe("match");
    expect(status(result, "hs_code")).toBe("match");
    expect(status(result, "incoterm")).toBe("mismatch");
    expect(result.checks.find(c => c.key === "incoterm")?.spread).toBeNull();
    expect(status(checkDocuments([a, doc("packing_list", { hs_code: "630239" })], true), "hs_code")).toBe("mismatch");
  });

  it("reports the numeric range and keeps missing, invalid and restricted values out", () => {
    const result = checkDocuments([invoice, packing, bl], false);
    expect(result.checks.find(c => c.key === "gross_weight_kg")?.spread).toBe(70);
    expect(result.checks.find(c => c.key === "invoice_value")?.cells).toEqual([]);
    const invalid = doc("packing_list", { package_count: "N/A" as unknown as number, consignee: "  " });
    expect(status(checkDocuments([invoice, invalid], true), "package_count")).toBe("single");
    expect(status(checkDocuments([invoice, invalid], true), "consignee")).toBe("missing");
  });

  it("identifies misfiled sources and includes them only after confirmation", () => {
    const misfiled = doc("shipping_bill", { package_count: 42 });
    misfiled.versions[0].looksLike = "packing_list";
    misfiled.versions[0].extractionStatus = "needs_review";
    const result = checkDocuments([invoice, misfiled], true);
    expect(result.excluded).toEqual([misfiled]);
    expect(status(result, "package_count")).toBe("single");
    misfiled.versions[0].extractionStatus = "done";
    expect(status(checkDocuments([invoice, misfiled], true), "package_count")).toBe("mismatch");
  });

  it("excludes a rejected current version until replaced", () => {
    const rejected = doc("bill_of_lading", { package_count: 120 });
    rejected.versions[0].approval.status = "rejected";
    const result = checkDocuments([invoice, rejected], true);
    expect(result.excluded).toEqual([rejected]);
    expect(status(result, "package_count")).toBe("single");
  });

  it("clears once a corrected invoice version agrees", () => {
    const fixed = doc("commercial_invoice", { gross_weight_kg: 1180, net_weight_kg: 1130, package_count: 120, invoice_value: 48500 }, 2);
    const r = checkDocuments([fixed, packing, bl], true);
    expect(r.checks.filter((c) => c.status === "mismatch")).toEqual([]);
    expect(r.sources[0].version.version).toBe(2);
  });

  it("hides invoice value from roles that may not see it", () => {
    expect(status(checkDocuments([invoice, packing], false), "invoice_value")).toBe("hidden");
  });

  it("compares shipping instructions but never treats pending or failed reads as matches", () => {
    const instructions = doc("shipping_instructions", { package_count: 120 });
    expect(status(checkDocuments([invoice, instructions], true), "package_count")).toBe("match");
    for (const state of ["pending", "failed"] as const) {
      instructions.versions[0].extractionStatus = state;
      expect(status(checkDocuments([invoice, instructions], true), "package_count")).toBe("single");
    }
    instructions.currentVersion = 2;
    expect(checkDocuments([invoice, instructions], true).sources).toHaveLength(1);
  });

  it("ignores documents outside the checked set", () => {
    const r = checkDocuments([doc("certificate_of_origin", { gross_weight_kg: 999 }), packing], true);
    expect(r.sources.map((s) => s.type)).toEqual(["packing_list"]);
  });

  it("includes the shipping bill, between the packing list and the bill of lading", () => {
    const sb = doc("shipping_bill", { gross_weight_kg: 1250, package_count: 120 });
    const r = checkDocuments([bl, sb, packing, invoice], true);
    expect(r.sources.map((s) => s.type)).toEqual(["commercial_invoice", "packing_list", "shipping_bill", "bill_of_lading"]);
    expect(r.checks.find((c) => c.key === "gross_weight_kg")?.cells.map((c) => c.value)).toEqual([1250, 1180, 1250, 1180]);
  });

  it("uses the auditor's tolerances: 0.5 kg on weights, none on package count", () => {
    const pounds = doc("commercial_invoice", { gross_weight_kg: 3480, net_weight_kg: 3119.99, package_count: 120 });
    const list = doc("packing_list", { gross_weight_kg: 3480.5, net_weight_kg: 3120, package_count: 120 });
    const r = checkDocuments([pounds, list], true);
    expect(status(r, "gross_weight_kg")).toBe("match"); // exactly 0.5 kg apart
    expect(status(r, "net_weight_kg")).toBe("match"); // 3,119.99 kg read from pounds vs 3,120 kg
    expect(status(checkDocuments([pounds, doc("packing_list", { gross_weight_kg: 3480.6 })], true), "gross_weight_kg")).toBe("mismatch");
    expect(status(checkDocuments([pounds, doc("packing_list", { package_count: 119 })], true), "package_count")).toBe("mismatch");
  });

  it("measures the spread across all three documents, not just neighbours", () => {
    const a = doc("commercial_invoice", { gross_weight_kg: 3480 });
    const b = doc("packing_list", { gross_weight_kg: 3480.4 });
    const c = doc("bill_of_lading", { gross_weight_kg: 3480.8 });
    expect(status(checkDocuments([a, b, c], true), "gross_weight_kg")).toBe("mismatch"); // 0.8 kg end to end
  });

  it("reads numbers stored as text, and compares other text ignoring case", () => {
    const a = doc("commercial_invoice", { gross_weight_kg: "3,480.00" as unknown as number, invoice_value: 48000 });
    const b = doc("packing_list", { gross_weight_kg: 3480.2 });
    expect(status(checkDocuments([a, b], true), "gross_weight_kg")).toBe("match");
  });
});
