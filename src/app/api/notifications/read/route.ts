import { z } from "zod";
import { errorResponse, requireUser } from "@/lib/access";
import { cols } from "@/lib/db";
import { assertSameOrigin } from "@/lib/security";
import { parseBody } from "@/server/room";

const Body = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string().min(1)).min(1).max(100) })]);

/** POST /api/notifications/read {all:true} | {ids:[...]}: marks the caller's own notifications read. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { user, session } = await requireUser();
    const body = await parseBody(req, Body);
    const c = await cols();
    const res = await c.notifications.updateMany(
      {
        userId: user._id,
        readAt: null,
        ...(session.sid ? { shipmentId: session.sid } : {}),
        ...("ids" in body ? { _id: { $in: body.ids } } : {}),
      },
      { $set: { readAt: new Date() } },
    );
    return Response.json({ marked: res.modifiedCount });
  } catch (err) {
    return errorResponse(err);
  }
}
