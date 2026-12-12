import { z } from "zod";
import type { Role } from "./types";

export const TRANSPORT_MODES = ["road", "sea", "air", "rail"] as const;
export const TransportMode = z.enum(TRANSPORT_MODES);
export type TransportMode = z.infer<typeof TransportMode>;
export const TRANSPORT_LABEL: Record<TransportMode, string> = { road: "Road", sea: "Sea", air: "Air", rail: "Rail" };

const location = z.string().trim().min(2).max(80);
const reference = z.string().trim().max(80);
const coordinate = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });

export const MAX_ROUTE_LEGS = 16;
export const TRACKING_EVENTS = ["departed", "checkpoint", "arrived"] as const;
export const TRACKING_EVENT_LABEL = { departed: "Departed", checkpoint: "Checkpoint", arrived: "Arrived" } as const;
export const TRACKING_STATUS_LABEL = { planned: "Planned", in_transit: "In transit", arrived: "Arrived" } as const;

const Leg = z.object({
  id: z.string(),
  mode: TransportMode,
  from: location,
  to: location,
  status: z.enum(["planned", "in_transit", "arrived"]),
});
const Event = z.object({
  legId: z.string(),
  kind: z.enum(TRACKING_EVENTS),
  location,
  coordinates: coordinate.nullable(),
  note: z.string().max(240).nullable(),
  reportedAt: z.coerce.date(),
  reportedBy: z.string(),
});
export const ShipmentTracking = z.object({
  revision: z.number().int().nonnegative(),
  reference,
  legs: z.array(Leg).max(MAX_ROUTE_LEGS),
  events: z.array(Event),
});
export type ShipmentTracking = z.infer<typeof ShipmentTracking>;
export type TrackingEventKind = (typeof TRACKING_EVENTS)[number];

const revision = z.number().int().nonnegative();
export const TrackingPlanInput = z.object({
  revision,
  reference,
  legs: z.array(z.object({ mode: TransportMode, to: location })).min(1).max(MAX_ROUTE_LEGS),
});
export type TrackingPlanInput = z.infer<typeof TrackingPlanInput>;
export const TrackingEventInput = z.object({
  revision,
  legId: z.string().min(1),
  kind: z.enum(TRACKING_EVENTS),
  location: location.optional(),
  coordinates: coordinate.optional(),
  note: z.string().trim().max(240).optional(),
});
export type TrackingEventInput = z.infer<typeof TrackingEventInput>;

export class TrackingStateError extends Error {}

export function mayPlanTracking(role: Role) {
  return role === "exporter" || role === "admin" || role === "forwarder";
}

export function mayReportTracking(role: Role) {
  return mayPlanTracking(role) || role === "transporter";
}

export function currentLegIndex(legs: readonly { status: ShipmentTracking["legs"][number]["status"] }[]) {
  return legs.findIndex(({ status }) => status !== "arrived");
}

export function emptyTracking(): ShipmentTracking {
  return { revision: 0, reference: "", legs: [], events: [] };
}

export function updateTrackingPlan(
  tracking: ShipmentTracking,
  endpoints: { origin: string; destination: string },
  input: TrackingPlanInput,
  newId: () => string,
): ShipmentTracking {
  const normalize = (place: string) => place.trim().toLowerCase().replace(/\s+/g, " ");
  const last = input.legs.at(-1)!;
  if (normalize(last.to) !== normalize(endpoints.destination)) {
    throw new TrackingStateError("The last leg must end at the shipment destination.");
  }
  const locked = tracking.legs.filter(({ status }) => status !== "planned");
  if (input.legs.length < locked.length) throw new TrackingStateError("Reported legs must stay on the route.");

  const legs = input.legs.map(({ mode, to }, index) => {
    const from = index === 0 ? endpoints.origin : input.legs[index - 1].to;
    if (normalize(from) === normalize(to)) throw new TrackingStateError("Each leg needs a different start and end.");
    const existing = locked[index];
    if (existing) {
      if (existing.mode !== mode || normalize(existing.to) !== normalize(to)) {
        throw new TrackingStateError("A leg with recorded movement cannot be changed.");
      }
      return existing;
    }
    return { id: newId(), from, to, mode, status: "planned" as const };
  });
  return { ...tracking, revision: tracking.revision + 1, reference: input.reference, legs };
}

export function recordTrackingEvent(
  tracking: ShipmentTracking,
  input: TrackingEventInput,
  actor: { name: string; at: Date },
): ShipmentTracking {
  const index = currentLegIndex(tracking.legs);
  const active = tracking.legs[index];
  if (!active || active.id !== input.legId) throw new TrackingStateError("Report movement on the current leg.");
  const departure = input.kind === "departed";
  const checkpoint = input.kind === "checkpoint";
  if (departure ? active.status !== "planned" : active.status !== "in_transit") {
    throw new TrackingStateError(departure ? "This leg has already departed." : "Record departure before updating this leg.");
  }
  if (checkpoint && !input.location) throw new TrackingStateError("Enter the checkpoint location.");
  const status = input.kind === "arrived" ? "arrived" : "in_transit";
  return {
    ...tracking,
    revision: tracking.revision + 1,
    legs: tracking.legs.map((leg, i) => i === index ? { ...leg, status } : leg),
    events: [...tracking.events, {
      legId: active.id,
      kind: input.kind,
      location: input.location ?? (departure ? active.from : active.to),
      coordinates: input.coordinates ?? null,
      note: input.note || null,
      reportedAt: actor.at,
      reportedBy: actor.name,
    }],
  };
}
