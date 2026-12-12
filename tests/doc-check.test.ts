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

  it("clears once a corrected invoice version agrees", () => {
    const fixed = doc("commercial_invoice", { gross_weight_kg: 1180, net_weight_kg: 1130, package_count: 120, invoice_value: 48500 }, 2);
    const r = checkDocuments([fixed, packing, bl], true);
    expect(r.checks.filter((c) => c.status === "mismatch")).toEqual([]);
    expect(r.sources[0].version.version).toBe(2);
  });

  it("hides invoice value from roles that may not see it", () => {
    expect(status(checkDocuments([invoice, packing], false), "invoice_value")).toBe("hidden");
  });

  it("ignores documents outside the checked set", () => {
    const r = checkDocuments([doc("shipping_bill", { gross_weight_kg: 999 }), packing], true);
    expect(r.sources.map((s) => s.type)).toEqual(["packing_list"]);
  });
});
