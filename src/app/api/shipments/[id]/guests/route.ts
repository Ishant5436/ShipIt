import { HttpError, errorResponse } from "@/lib/access";
import { cols } from "@/lib/db";
import { notifyMembers } from "@/lib/notify";
import { publish } from "@/lib/realtime";
import { requireChatAccess } from "@/lib/room-codes";
import { assertSameOrigin } from "@/lib/security";

// A guest may request an invitation. Only the existing exporter invite flow grants access.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await params;
    const access = await requireChatAccess(id);
    if (access.kind !== "guest") throw new HttpError(409, "You already have partner access");
    const { guests } = await cols();
    const result = await guests.updateOne(
      { shipmentId: id, userId: access.user._id, removedAt: null, accessRequestedAt: { $exists: false } },
      { $set: { accessRequestedAt: new Date() } },
    );
    if (result.modifiedCount) {
      await notifyMembers(id, { roles: ["exporter"] }, {
        kind: "invite", title: "Partner access requested",
        body: `${access.user.name} requested access to ${access.shipment.code}. Choose a role under Partners to invite them.`,
        href: `/s/${id}?section=partners`,
      });
      await publish(id, "guest.requested");
    }
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
