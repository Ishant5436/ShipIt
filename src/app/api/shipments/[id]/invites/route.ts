import { HttpError, requireMember } from "@/lib/access";
import { cols } from "@/lib/db";
import { invitePartner } from "@/lib/ops";
import { InviteInput } from "@/app/shipments/new/schema";
import { routeError } from "@/app/api/auth/route-error";

/**
 * POST /api/shipments/[id]/invites { email, name, org, role } -> { url, expiresAt, partnerId }.
 * Exporter (or admin) only. The partner also receives the link by email (visible at /dev/outbox offline).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id, ["exporter"]);
    const body = InviteInput.parse(await req.json());

    // invitePartner overwrites the invited user's role on this shipment, so refuse
    // emails that belong to the exporter or an admin instead of downgrading them.
    const { users, members } = await cols();
    const existing = await users.findOne({ email: body.email.toLowerCase() });
    if (existing) {
      const membership = await members.findOne({ shipmentId: ctx.shipment._id, userId: existing._id });
      if (existing._id === ctx.user._id || existing.role === "admin" || membership?.role === "exporter") {
        throw new HttpError(409, "That email belongs to the exporter or an admin, who already have access");
      }
    }

    const { partner, url, expiresAt } = await invitePartner(ctx, body);
    return Response.json({ url, expiresAt, partnerId: partner._id });
  } catch (err) {
    return routeError(err);
  }
}
