import { describe, expect, it } from "vitest";
import { canonicalPlaces } from "@/lib/places";
import { emptyDirectoryReason, rankProviders, type Lane, type Provider } from "@/lib/services";

const partner = (over: Partial<Provider>): Provider => ({
  _id: "p", org: "Harbour Freight", role: "forwarder", modes: ["sea"], coverage: "Mumbai, Rotterdam",
  specialties: "FCL textiles", verified: false, ...over,
});
const lane: Lane = { origin: "Bom", destination: "Rotterdam", cargo: "Textiles", mode: "sea" };

describe("place aliases", () => {
  it("reads codes, old names and spellings as one place", () => {
    expect(canonicalPlaces("BOM")).toBe(canonicalPlaces("Bombay"));
    expect(canonicalPlaces("Bombay")).toBe(canonicalPlaces("Mumbai"));
    expect(canonicalPlaces("JNPT")).toBe(canonicalPlaces("Nhava Sheva"));
    expect(canonicalPlaces("New Delhi")).toBe(canonicalPlaces("Delhi"));
  });

  it("leaves words that only contain an alias alone", () => {
    expect(canonicalPlaces("Bombardier delivery")).toBe("bombardier delivery");
  });

  it("ranks a Mumbai partner as an origin match for a shipment from Bom", () => {
    const [ranked] = rankProviders([partner({})], "freight", lane);
    expect(ranked.reasons).toEqual(expect.arrayContaining(["origin", "destination", "sea mode", "cargo"]));
  });

  it("finds a Mumbai partner when searching for Bom", () => {
    expect(rankProviders([partner({})], "freight", undefined, { query: "Bom" })).toHaveLength(1);
    expect(rankProviders([partner({})], "freight", undefined, { query: "Chennai" })).toHaveLength(0);
  });
});

describe("empty directory reason", () => {
  it("says when nobody offers the service yet", () => {
    expect(emptyDirectoryReason([partner({ role: "cha" })], "freight", lane)).toMatch(/No freight forwarding partners have published/);
  });

  it("says when listed partners do not serve the shipment's mode", () => {
    expect(emptyDirectoryReason([partner({ modes: ["air"] })], "freight", lane)).toMatch(/serve sea shipments/);
  });

  it("leaves it to the filters when listings fit", () => {
    expect(emptyDirectoryReason([partner({})], "freight", lane)).toBeNull();
  });
});
