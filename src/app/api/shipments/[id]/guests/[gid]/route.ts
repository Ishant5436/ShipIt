import { errorResponse, requireMember } from "@/lib/access";
import { removeGuest } from "@/lib/room-codes";
import { assertSameOrigin } from "@/lib/security";

/** DELETE: exporter/admin removes a chat guest from the room. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; gid: string }> }) {
  try {
    assertSameOrigin(req);
    const { id, gid } = await params;
    const ctx = await requireMember(id, ["exporter"]);
    await removeGuest(ctx, gid);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
