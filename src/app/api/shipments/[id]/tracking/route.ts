import { errorResponse, HttpError, requireMember } from "@/lib/access";
import { audit } from "@/lib/audit";
import { cols, newId } from "@/lib/db";
import { publish } from "@/lib/realtime";
import { assertSameOrigin } from "@/lib/security";
import {
  emptyTracking, mayPlanTracking, mayReportTracking, recordTrackingEvent, TrackingEventInput,
  TrackingPlanInput, TrackingStateError, updateTrackingPlan, type ShipmentTracking,
} from "@/lib/tracking";
import { parseBody } from "@/server/room";

async function save(shipmentId: string, previous: ShipmentTracking | undefined, tracking: ShipmentTracking) {
  const { shipments } = await cols();
  const condition = previous ? { "tracking.revision": previous.revision } : { tracking: { $exists: false } };
  const result = await shipments.updateOne({ _id: shipmentId, ...condition }, { $set: { tracking, updatedAt: new Date() } });
  if (!result.matchedCount) throw new HttpError(409, "Tracking changed. Refresh the shipment and try again.");
}

async function mutate(request: Request, id: string, intent: "plan" | "event") {
  try {
    assertSameOrigin(request);
    const ctx = await requireMember(id);
    const previous = ctx.shipment.tracking;
    const current = previous ?? emptyTracking();
    const actor = { type: "user", id: ctx.user._id, name: ctx.user.name } as const;

    if (intent === "plan") {
      if (!mayPlanTracking(ctx.role)) throw new HttpError(403, "Only the exporter or freight forwarder can plan the route.");
      const input = await parseBody(request, TrackingPlanInput);
      if (input.revision !== current.revision) throw new HttpError(409, "Tracking changed. Refresh the shipment and try again.");
      const next = updateTrackingPlan(current, ctx.shipment, input, newId);
      await save(id, previous, next);
      await audit(id, actor, "tracking.planned", { legs: input.legs.length });
    } else {
      if (!mayReportTracking(ctx.role)) throw new HttpError(403, "You have read-only access to tracking.");
      const input = await parseBody(request, TrackingEventInput);
      if (input.revision !== current.revision) throw new HttpError(409, "Tracking changed. Refresh the shipment and try again.");
      const next = recordTrackingEvent(current, input, { name: ctx.user.name, at: new Date() });
      await save(id, previous, next);
      await audit(id, actor, "tracking.reported", { kind: input.kind, location: next.events.at(-1)?.location });
    }
    await publish(id, "tracking.updated");
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err instanceof TrackingStateError ? new HttpError(409, err.message) : err);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mutate(request, (await params).id, "plan");
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mutate(request, (await params).id, "event");
}
