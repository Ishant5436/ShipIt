import { describe, expect, it } from "vitest";
import { compareFields, lowConfidenceFields, mismatchTitle } from "@/agents/rules";
import type { ExtractedFields } from "@/lib/types";

const invoice: ExtractedFields = {
  consignee: "Rotterdam Fresh Foods B.V.",
  hs_code: "0910.30.00",
  gross_weight_kg: 1250,
  net_weight_kg: 1100,
  package_count: 50,
  incoterm: "FOB",
  invoice_value: 12500,
};

describe("compareFields", () => {
  it("flags the planted 1,250 kg vs 1,180 kg gross weight mismatch as high severity", () => {
    const packing: ExtractedFields = { ...invoice, gross_weight_kg: 1180, invoice_value: null };
    const found = compareFields(invoice, packing);
    expect(found).toHaveLength(1);
    expect(found[0]).toEqual({ field: "gross_weight_kg", a: 1250, b: 1180, severity: "high" });
    expect(mismatchTitle(found[0])).toBe("Gross weight mismatch: invoice 1,250 kg vs packing list 1,180 kg");
  });

  it("returns nothing when both documents agree", () => {
    expect(compareFields(invoice, { ...invoice })).toEqual([]);
  });

  it("allows 0.5 kg of tolerance on weights but not more", () => {
    expect(compareFields(invoice, { ...invoice, gross_weight_kg: 1249.6 })).toEqual([]);
    expect(compareFields(invoice, { ...invoice, gross_weight_kg: 1249.4 })).toHaveLength(1);
  });

  it("flags net weight and package count differences as medium severity", () => {
    const found = compareFields(invoice, { ...invoice, net_weight_kg: 1090, package_count: 48 });
    expect(found.map((m) => [m.field, m.severity])).toEqual([
      ["net_weight_kg", "medium"],
      ["package_count", "medium"],
    ]);
  });

  it("matches HS codes on the first six digits only", () => {
    expect(compareFields({ hs_code: "0910.30.00" }, { hs_code: "091030" })).toEqual([]);
    expect(compareFields({ hs_code: "0910 30 11" }, { hs_code: "0910.30.99" })).toEqual([]);
    const found = compareFields({ hs_code: "0910.30.00" }, { hs_code: "0910.99.00" });
    expect(found).toHaveLength(1);
    expect(found[0].field).toBe("hs_code");
  });

  it("compares consignee and incoterm ignoring case and extra spaces", () => {
    const packing: ExtractedFields = {
      consignee: "  rotterdam   FRESH foods b.v. ",
      incoterm: "fob",
    };
    expect(compareFields(invoice, packing)).toEqual([]);
    expect(compareFields(invoice, { consignee: "Hamburg Spices GmbH" }).map((m) => m.field)).toEqual(["consignee"]);
  });

  it("skips a field when either side is null or missing", () => {
    expect(compareFields({ gross_weight_kg: null, package_count: 10 }, { gross_weight_kg: 5, package_count: null })).toEqual([]);
    expect(compareFields({ consignee: "A" }, {})).toEqual([]);
  });

  it("never compares invoice_value", () => {
    expect(compareFields({ invoice_value: 100 }, { invoice_value: 999 })).toEqual([]);
  });
});

describe("lowConfidenceFields", () => {
  it("lists fields below the 0.7 threshold, sorted", () => {
    expect(lowConfidenceFields({ hs_code: 0.4, consignee: 0.95, gross_weight_kg: 0.69, package_count: 0.7 })).toEqual([
      "gross_weight_kg",
      "hs_code",
    ]);
  });

  it("accepts a custom threshold", () => {
    expect(lowConfidenceFields({ a: 0.8, b: 0.95 }, 0.9)).toEqual(["a"]);
  });
});
