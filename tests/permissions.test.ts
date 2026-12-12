import { describe, expect, it } from "vitest";
import { canSee, redactShipment, redactVersion, scrubRestricted } from "@/lib/access";
import { ROLES, type DocumentVersion, type Role, type Shipment } from "@/lib/types";

const shipment: Shipment = {
  _id: "s1",
  code: "SHP-2026-0042",
  title: "Spices to Rotterdam",
  origin: "Nhava Sheva",
  destination: "Rotterdam",
  mode: "sea",
  incoterm: "FOB",
  cargo: "Black pepper, 50 bags",
  etd: new Date("2026-03-20T00:00:00Z"),
  cutoff: new Date("2026-03-15T00:00:00Z"),
  status: "active",
  invoiceValue: 12500,
  freightRate: 800,
  currency: "USD",
  health: { score: 80, band: "green", reasons: [], suggestedAction: null, updatedAt: new Date("2026-03-10T00:00:00Z") },
  createdBy: "u1",
  createdAt: new Date("2026-03-01T00:00:00Z"),
  updatedAt: new Date("2026-03-01T00:00:00Z"),
};

const version: DocumentVersion = {
  _id: "v1",
  documentId: "d1",
  shipmentId: "s1",
  version: 1,
  storageKey: "s1/v1-invoice.pdf",
  fileName: "invoice.pdf",
  mimeType: "application/pdf",
  size: 10,
  extracted_fields: { consignee: "Rotterdam Fresh Foods", gross_weight_kg: 1250, invoice_value: 12500 },
  extraction_confidence: null,
  extraction_status: "done",
  approval: { status: "pending", by: null, at: null, note: null },
  uploadedBy: "u1",
  createdAt: new Date("2026-03-01T00:00:00Z"),
};

const INVOICE_ROLES: Role[] = ["exporter", "cha", "admin"];
const FREIGHT_ROLES: Role[] = ["exporter", "forwarder", "admin"];

describe("canSee", () => {
  for (const role of ROLES) {
    it(`${role}: invoice value ${INVOICE_ROLES.includes(role)}, freight rate ${FREIGHT_ROLES.includes(role)}`, () => {
      expect(canSee(role, "invoiceValue")).toBe(INVOICE_ROLES.includes(role));
      expect(canSee(role, "freightRate")).toBe(FREIGHT_ROLES.includes(role));
    });
  }
});

describe("redactShipment", () => {
  for (const role of ROLES) {
    it(`${role} receives only the values it may see`, () => {
      const out = redactShipment(shipment, role);
      expect(out.invoiceValue).toBe(INVOICE_ROLES.includes(role) ? 12500 : null);
      expect(out.freightRate).toBe(FREIGHT_ROLES.includes(role) ? 800 : null);
      expect(out.code).toBe(shipment.code);
    });
  }

  it("does not mutate the original shipment", () => {
    redactShipment(shipment, "transporter");
    expect(shipment.invoiceValue).toBe(12500);
    expect(shipment.freightRate).toBe(800);
  });
});

describe("redactVersion", () => {
  for (const role of ROLES) {
    it(`${role}: extracted invoice value ${INVOICE_ROLES.includes(role) ? "visible" : "hidden"}`, () => {
      const out = redactVersion(version, role);
      expect(out.extracted_fields?.invoice_value).toBe(INVOICE_ROLES.includes(role) ? 12500 : null);
      expect(out.extracted_fields?.gross_weight_kg).toBe(1250);
    });
  }

  it("passes through a version with no extraction", () => {
    const empty = { ...version, extracted_fields: null };
    expect(redactVersion(empty, "transporter")).toBe(empty);
  });
});

describe("scrubRestricted", () => {
  it("removes the plain, comma and decimal forms of a restricted number", () => {
    const text = "Invoice 12500 total, also written 12,500 or 12500.00 or 12,500.00 in the file.";
    const out = scrubRestricted(text, [12500]);
    expect(out).not.toContain("12500");
    expect(out).not.toContain("12,500");
    expect(out).toContain("[restricted]");
  });

  it("scrubs every value in the list and ignores null", () => {
    const out = scrubRestricted("Rate 800 and value 12,500", [12500, 800, null, undefined]);
    expect(out).toBe("Rate [restricted] and value [restricted]");
  });

  it("leaves unrelated numbers alone", () => {
    expect(scrubRestricted("Gross weight 1,250 kg", [12500])).toBe("Gross weight 1,250 kg");
  });
});
