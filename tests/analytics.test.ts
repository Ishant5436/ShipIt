import { describe, expect, it } from "vitest";
import { compareOffers, documentReadiness, reportingDate, volumeSeries, type FleetItem } from "../src/lib/analytics";

describe("shipment creation chart", () => {
  const items: FleetItem[] = ["2025-12-25", "2025-12-31", "2026-01-01", "2026-01-01"]
    .map((created, i) => ({ id: String(i), status: i === 2 ? "closed" : "green", created }));

  it("groups by the dashboard's IST midnight, including at year end", () => {
    expect(reportingDate(new Date("2025-12-31T18:29:59Z"))).toBe("2025-12-31");
    expect(reportingDate(new Date("2025-12-31T18:30:00Z"))).toBe("2026-01-01");
  });

  it("fills seven dates and ignores older shipments", () => {
    const series = volumeSeries(items, "2026-01-01", "7d");
    expect(series[0].key).toBe("2025-12-26");
    expect(series.map(s => s.count)).toEqual([0, 0, 0, 0, 0, 1, 2]);
  });

  it("keeps month boundaries on the 31st and includes closed shipments", () => {
    const series = volumeSeries(items, "2026-03-31", "6m");
    expect(series.map(s => s.key)).toEqual(["2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03"]);
    expect(series.map(s => s.count)).toEqual([0, 0, 2, 2, 0, 0]);
    expect(volumeSeries([], "2026-03-31", "12m").map(s => s.count)).toEqual(Array(12).fill(0));
  });
});

describe("document readiness", () => {
  it.each([
    ["awb_issued", "air_waybill"], ["bl_issued", "bill_of_lading"], ["road_waybill_issued", "road_waybill"],
  ])("counts only applicable transport documents for %s", (key, type) => {
    const files = documentReadiness([], [{ key: "customs_cleared" }, { key }]);
    expect(files.map(f => f.type)).toEqual(["commercial_invoice", "packing_list", "shipping_bill", type]);
    expect(files.every(f => f.status === "missing")).toBe(true);
  });

  it("counts current approvals once and includes supplied optional documents", () => {
    const files = documentReadiness([
      { id: "invoice", type: "commercial_invoice", currentVersion: 2, versions: [
        { version: 2, approval: { status: "rejected" } }, { version: 1, approval: { status: "approved" } },
      ] },
      { id: "instructions", type: "shipping_instructions", currentVersion: 1,
        versions: [{ version: 1, approval: { status: "pending" } }] },
    ], []);
    expect(files.map(f => [f.type, f.status])).toEqual([
      ["commercial_invoice", "rejected"], ["packing_list", "missing"], ["shipping_instructions", "pending"],
    ]);
  });
});

describe("offer comparisons", () => {
  const offers = [
    { id: "a", provider: "A", currency: "USD", amount: 200, transitDays: 6 },
    { id: "b", provider: "B", currency: "INR", amount: 9000, transitDays: 4 },
    { id: "c", provider: "C", currency: "USD", amount: 100, transitDays: null },
    { id: "d", provider: "D", currency: "USD", amount: 100, transitDays: 0 },
  ];

  it("separates currencies, scales bars independently and keeps ties", () => {
    const groups = compareOffers(offers, "price");
    expect(groups.map(g => g.unit)).toEqual(["USD", "INR"]);
    expect(groups[0].rows.map(r => [r.id, r.width, r.best])).toEqual([
      ["c", 50, true], ["d", 50, true], ["a", 100, false],
    ]);
    expect(groups[1].rows[0]).toMatchObject({ id: "b", width: 100, best: false });
  });

  it("compares transit days across currencies and skips missing or invalid data", () => {
    const [group] = compareOffers(offers, "days");
    expect(group.rows.map(r => [r.id, r.best])).toEqual([["b", true], ["a", false]]);
    expect(compareOffers([{ ...offers[0], amount: Infinity }], "price")).toEqual([]);
    expect(compareOffers(offers.slice(1), "days")[0].rows[0].best).toBe(false);
  });
});
