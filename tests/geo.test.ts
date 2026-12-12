import { describe, expect, it } from "vitest";
import { estimateEta, greatCircleKm, greatCirclePoints, interpolate, parsePort, routeProgress } from "../src/lib/geo";

describe("parsePort", () => {
  it("prefers the UN/LOCODE in parentheses", () => {
    expect(parsePort("Nhava Sheva (INNSA)")).toMatchObject({ code: "INNSA", name: "Nhava Sheva" });
    expect(parsePort("Somewhere (NLRTM)")?.code).toBe("NLRTM");
  });
  it("falls back to the port name, and returns null when unknown", () => {
    expect(parsePort("Port of Rotterdam")?.code).toBe("NLRTM");
    expect(parsePort("Atlantis harbour")).toBeNull();
    expect(parsePort("Unknown (ZZZZZ)")).toBeNull();
  });
});

describe("distances and points", () => {
  it("gives a plausible Nhava Sheva to Rotterdam distance", () => {
    const km = greatCircleKm(parsePort("(INNSA)")!, parsePort("(NLRTM)")!);
    expect(km).toBeGreaterThan(6500);
    expect(km).toBeLessThan(7200);
  });
  it("interpolates from origin to destination", () => {
    const a = parsePort("(INNSA)")!;
    const b = parsePort("(SGSIN)")!;
    expect(interpolate(a, b, 0)[0]).toBeCloseTo(a.lat, 5);
    expect(interpolate(a, b, 1)[1]).toBeCloseTo(b.lon, 5);
    expect(greatCirclePoints(a, b, 10)).toHaveLength(11);
  });
});

describe("estimateEta", () => {
  const etd = new Date("2026-12-10T00:00:00Z");
  it("uses the accepted quote's transit days when there is one", () => {
    const e = estimateEta({ etd, mode: "sea", distanceKm: 6800, quotedTransitDays: 24 });
    expect(e).toMatchObject({ basis: "quote", transitDays: 24 });
    expect(e!.eta.toISOString()).toBe("2027-01-03T00:00:00.000Z");
  });
  it("estimates from distance otherwise, and gives nothing without ports", () => {
    const sea = estimateEta({ etd, mode: "sea", distanceKm: 6800, quotedTransitDays: null });
    expect(sea?.basis).toBe("distance");
    expect(sea!.transitDays).toBeGreaterThanOrEqual(14);
    expect(sea!.transitDays).toBeLessThanOrEqual(20);
    expect(estimateEta({ etd, mode: "air", distanceKm: 6800, quotedTransitDays: null })?.transitDays).toBe(2);
    expect(estimateEta({ etd, mode: "sea", distanceKm: null, quotedTransitDays: null })).toBeNull();
  });
});

describe("routeProgress", () => {
  const etd = new Date("2026-12-10T00:00:00Z");
  const eta = new Date("2026-12-30T00:00:00Z");
  it("stays at the origin until the cargo is loaded", () => {
    expect(routeProgress({ loaded: false, closed: false, etd, eta, now: new Date("2026-12-20T00:00:00Z") })).toBe(0);
  });
  it("moves with elapsed time after loading, never claiming arrival before closing", () => {
    expect(routeProgress({ loaded: true, closed: false, etd, eta, now: new Date("2026-12-20T00:00:00Z") })).toBeCloseTo(0.5, 5);
    expect(routeProgress({ loaded: true, closed: false, etd, eta, now: new Date("2027-02-01T00:00:00Z") })).toBe(0.95);
    expect(routeProgress({ loaded: true, closed: true, etd, eta, now: etd })).toBe(1);
  });
});
