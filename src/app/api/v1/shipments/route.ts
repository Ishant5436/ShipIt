import { routeError } from "@/app/api/auth/route-error";
import { listShipmentsFor } from "@/app/dashboard/data";
import { ShipmentInput } from "@/app/shipments/new/schema";
import { createShipment } from "@/lib/ops";
import { apiUser, importShipment, requireCreator } from "@/server/integrations";

export async function GET(req: Request) {
  try {
    const user = await apiUser(req);
    const rows = await listShipmentsFor(user, { sid: null });
    const shipments = rows.map(({ shipment: s, nextMilestone, eta, openIssues }) => ({
      id: s._id, code: s.code, title: s.title, origin: s.origin, destination: s.destination,
      mode: s.mode, etd: s.etd, cutoff: s.cutoff, status: s.status, nextMilestone, openIssues, eta,
    }));
    return Response.json({ shipments }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return routeError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await apiUser(req);
    requireCreator(user);
    const key = req.headers.get("Idempotency-Key")?.trim();
    if (key !== undefined && (!key || key.length > 128)) {
      return Response.json({ error: "Idempotency-Key must be 1–128 characters" }, { status: 400 });
    }
    const input = ShipmentInput.parse(await req.json());
    const shipment = key ? await importShipment(user, input, `api:${key}`) : await createShipment(user, input);
    return Response.json({ id: shipment._id, code: shipment.code }, { status: 201 });
  } catch (err) {
    return routeError(err);
  }
}
