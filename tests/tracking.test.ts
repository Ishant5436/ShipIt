import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST, PUT } from "@/app/api/shipments/[id]/tracking/route";
import { canUpload, milestoneDocumentGate, movementLabel, uploadableTypes } from "@/lib/flows";
import {
  currentLegIndex, emptyTracking, recordTrackingEvent, updateTrackingPlan, type TrackingPlanInput,
} from "@/lib/tracking";

const backend = vi.hoisted(() => ({
  requireMember: vi.fn(), updateOne: vi.fn(), audit: vi.fn(), publish: vi.fn(),
}));
vi.mock("@/lib/access", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/access")>(),
  requireMember: backend.requireMember,
}));
vi.mock("@/lib/db", () => ({
  cols: async () => ({ shipments: { updateOne: backend.updateOne } }),
  newId: () => "new-leg",
}));
vi.mock("@/lib/audit", () => ({ audit: backend.audit }));
vi.mock("@/lib/realtime", () => ({ publish: backend.publish }));

const endpoints = { origin: "Warehouse", destination: "Final depot" };
const plan: TrackingPlanInput = {
  revision: 0,
  reference: "BOX-100",
  legs: [
    { mode: "road", to: "Rail terminal" },
    { mode: "rail", to: "Port" },
    { mode: "sea", to: "Hub port" },
    { mode: "air", to: "Final depot" },
  ],
};
const actor = { name: "Test partner", at: new Date("2026-12-12T12:00:00Z") };

beforeEach(() => {
  vi.resetAllMocks();
  backend.requireMember.mockResolvedValue({ role: "exporter", user: { _id: "u1", name: actor.name }, shipment: endpoints });
  backend.updateOne.mockResolvedValue({ matchedCount: 1 });
});

function routeRequest(method: string, body: unknown) {
  return new Request("http://localhost/api/shipments/test/tracking", { method, body: JSON.stringify(body) });
}

describe("Multimodal container tracking", () => {
  it("tracks the same reference through road, rail, sea and air to final delivery", () => {
    let number = 0;
    let tracking = updateTrackingPlan(emptyTracking(), endpoints, plan, () => "leg-" + ++number);
    for (const expected of plan.legs) {
      const leg = tracking.legs[currentLegIndex(tracking.legs)];
      expect(leg.mode).toBe(expected.mode);
      tracking = recordTrackingEvent(tracking, { revision: tracking.revision, legId: leg.id, kind: "departed" }, actor);
      tracking = recordTrackingEvent(tracking, {
        revision: tracking.revision, legId: leg.id, kind: "checkpoint", location: "Interchange", coordinates: { lat: 10, lon: 20 },
      }, actor);
      tracking = recordTrackingEvent(tracking, { revision: tracking.revision, legId: leg.id, kind: "arrived" }, actor);
    }
    expect(tracking.reference).toBe("BOX-100");
    expect(currentLegIndex(tracking.legs)).toBe(-1);
    expect(tracking.events).toHaveLength(12);
    expect(tracking.events.at(-1)).toMatchObject({ kind: "arrived", location: endpoints.destination });
  });

  it("preserves reported movement and rejects skipping a leg or changing its history", () => {
    let number = 0;
    const tracking = updateTrackingPlan(emptyTracking(), endpoints, plan, () => "leg-" + ++number);
    const leg = tracking.legs[0];
    expect(() => recordTrackingEvent(tracking, { revision: 1, legId: leg.id, kind: "arrived" }, actor)).toThrow("Record departure");
    expect(() => recordTrackingEvent(tracking, { revision: 1, legId: tracking.legs[1].id, kind: "departed" }, actor)).toThrow("current leg");
    const moving = recordTrackingEvent(tracking, { revision: 1, legId: leg.id, kind: "departed" }, actor);
    expect(() => updateTrackingPlan(moving, endpoints, { ...plan, legs: [
      { mode: "air", to: plan.legs[0].to }, ...plan.legs.slice(1),
    ] }, () => "new")).toThrow("cannot be changed");
    const rerouted = updateTrackingPlan(moving, endpoints, { ...plan, legs: [
      plan.legs[0], { mode: "rail", to: endpoints.destination },
    ] }, () => "rerouted");
    expect(rerouted.legs[0]).toEqual(moving.legs[0]);
    expect(rerouted.events).toEqual(moving.events);
  });

  it("keeps the original sea paperwork and uses transport documents appropriate to other modes", () => {
    expect(milestoneDocumentGate("bl_issued")).toBe("bill_of_lading");
    expect(milestoneDocumentGate("bl_issued", "air")).toBe("air_waybill");
    expect(milestoneDocumentGate("bl_issued", "road")).toBe("road_consignment_note");
    expect(milestoneDocumentGate("bl_issued", "rail")).toBe("rail_consignment_note");
    expect(movementLabel("loaded", "Loaded on vessel", "rail")).toBe("Loaded onto train");
    expect(uploadableTypes("forwarder", ["sea", "air", "rail"])).toEqual([
      "bill_of_lading", "air_waybill", "rail_consignment_note", "other",
    ]);
    expect(canUpload("transporter", "rail_consignment_note", ["sea"])).toBe(false);
    expect(canUpload("transporter", "rail_consignment_note", ["rail"])).toBe(true);
  });

  it("uses a compare-and-swap when a legacy shipment gets its first route", async () => {
    const response = await PUT(routeRequest("PUT", plan), { params: Promise.resolve({ id: "shipment1" }) });
    expect(response.status).toBe(200);
    expect(backend.updateOne).toHaveBeenCalledWith({ _id: "shipment1", tracking: { $exists: false } }, {
      $set: expect.objectContaining({ tracking: expect.objectContaining({ revision: 1 }) }),
    });
    backend.updateOne.mockResolvedValueOnce({ matchedCount: 0 });
    const conflict = await PUT(routeRequest("PUT", plan), { params: Promise.resolve({ id: "shipment1" }) });
    expect(conflict.status).toBe(409);
    expect(backend.publish).toHaveBeenCalledTimes(1);
  });

  it("lets transporters report movement but reserves route planning for shipment coordinators", async () => {
    backend.requireMember.mockResolvedValue({ role: "transporter", user: { _id: "u2", name: actor.name }, shipment: {
      ...endpoints, tracking: updateTrackingPlan(emptyTracking(), endpoints, plan, () => "new-leg"),
    } });
    expect((await PUT(routeRequest("PUT", plan), { params: Promise.resolve({ id: "shipment1" }) })).status).toBe(403);
    const response = await POST(routeRequest("POST", { revision: 1, legId: "new-leg", kind: "departed" }), {
      params: Promise.resolve({ id: "shipment1" }),
    });
    expect(response.status).toBe(200);
    expect(backend.updateOne).toHaveBeenCalledWith({ _id: "shipment1", "tracking.revision": 1 }, expect.anything());
  });
});
