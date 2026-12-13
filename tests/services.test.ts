import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { rankProviders, requestView, ServiceAction, type Provider, type ServiceRequest } from "@/lib/services";
import { webhookPayload } from "@/lib/webhook";
import { columns, parseShipments } from "@/server/integrations";

describe("provider selection", () => {
  const provider: Provider = {
    _id: "a", org: "Depot", role: "warehouse", coverage: "Mundra", modes: ["sea"], specialties: "Textiles", verified: false,
  };
  it("filters by service and explains the strongest route match", () => {
    const ranked = rankProviders([
      { ...provider, _id: "b", coverage: "Tokyo", verified: true },
      { ...provider, _id: "c", role: "cha" }, provider,
    ], "storage", { origin: "Mundra (INMUN)", destination: "Dubai", cargo: "Cotton textiles", mode: "sea" });
    expect(ranked.map(p => p._id)).toEqual(["a", "b"]);
    expect(ranked[0].reasons).toEqual(["sea mode", "origin", "cargo"]);
  });
  it("removes hidden recipients and incompatible freight modes before ranking", () => {
    const lane = { origin: "Mundra", destination: "Dubai", cargo: "Cotton", mode: "air" as const };
    const candidates: Provider[] = [
      { ...provider, role: "forwarder", modes: ["road"], verified: true, coverage: "Mundra Dubai" },
      { ...provider, _id: "b", role: "forwarder", modes: ["air"] },
      { ...provider, _id: "c", role: "forwarder", modes: ["air"], org: "Air Freight", verified: true },
    ];
    expect(rankProviders(candidates, "freight", lane).map(p => p._id)).toEqual(["c", "b"]);
    expect(rankProviders(candidates, "freight", lane, { verified: true }).map(p => p._id)).toEqual(["c"]);
    expect(rankProviders(candidates, "freight", lane, { query: "missing" })).toEqual([]);
  });

  it("does not let a profile submit its own verification or role", () => {
    const input = ServiceAction.parse({ action: "list", ...provider, verified: true });
    expect(input).not.toHaveProperty("verified");
    expect(input).not.toHaveProperty("role");
  });
  it("keeps competing offers private and reveals the room only to the winner", () => {
    const request: ServiceRequest = {
      _id: "request", code: "SHP", requester: "owner", shipmentId: "room", route: "A to B", winner: "b",
      createdAt: new Date(), service: "storage", currency: "USD", brief: "One week",
      bids: [
        { providerId: "a", org: "A", status: "quoted", amount: 100 },
        { providerId: "b", org: "B", status: "quoted", amount: 90 },
      ],
    };
    expect(requestView(request, "owner")?.bids).toHaveLength(2);
    expect(requestView(request, "c")).toBeNull();
    expect(requestView(request, "a")).toMatchObject({ bids: [request.bids[0]], shipmentId: null, winner: null, closed: true });
    expect(requestView(request, "b")?.shipmentId).toBe("room");
    expect(requestView({ ...request, winner: null }, "b")?.shipmentId).toBeNull();
  });
});

describe("integrations", () => {
  const row = 'Textiles,Mundra,Dubai,sea,FOB,"Cotton, packed",2027-02-12T10:00:00Z,2027-02-10T10:00:00Z,usd';
  const csv = [columns.join(","), row].join("\r\n");
  it("imports quoted values through the shipment schema", () => {
    expect(parseShipments(csv)[0]).toMatchObject({ cargo: "Cotton, packed", currency: "USD", invoiceValue: null, etd: expect.any(Date) });
  });
  it("rejects a bad batch before writing", () => {
    expect(() => parseShipments(csv + "\n" + row.replace("sea", "bad"))).toThrow(/Row 3, mode/);
    expect(() => parseShipments(csv.replace("origin", "title"))).toThrow(/headers/);
    expect(() => parseShipments(csv + ("\n" + row).repeat(25))).toThrow(/25/);
  });
  it("signs the exact event body and omits private audit data", () => {
    const { body, signature } = webhookPayload({
      _id: "event", shipmentId: "shipment", action: "quote.accepted", at: new Date(),
      actor: { type: "user", id: "u", name: "private" }, detail: { amount: 12345 },
    }, "test");
    expect(Object.keys(JSON.parse(body))).toEqual(["id", "shipmentId", "action", "at"]);
    expect(signature).toBe(createHmac("sha256", "test").update(body).digest("hex"));
  });
});
