import { HttpError, requireUser } from "@/lib/access";
import { createShipment } from "@/lib/ops";
import { listShipmentsFor } from "@/app/dashboard/data";
import { ShipmentInput } from "@/app/shipments/new/schema";
import { routeError } from "../auth/route-error";

/** GET /api/shipments -> { shipments: ShipmentRow[] } for the session user, newest first, redacted by role. */
export async function GET() {
  try {
    const { user, session } = await requireUser();
    const shipments = await listShipmentsFor(user, session);
    return Response.json({ shipments });
  } catch (err) {
    return routeError(err);
  }
}

/** POST /api/shipments -> { id, code }. Exporters and admins only; magic-link sessions cannot create. */
export async function POST(req: Request) {
  try {
    const { user, session } = await requireUser();
    if (session.sid) throw new HttpError(403, "A magic-link session cannot create shipments");
    if (user.role !== "exporter" && user.role !== "admin") {
      throw new HttpError(403, "Only exporters can create shipments");
    }
    const input = ShipmentInput.parse(await req.json());
    const shipment = await createShipment(user, input);
    return Response.json({ id: shipment._id, code: shipment.code });
  } catch (err) {
    return routeError(err);
  }
}
