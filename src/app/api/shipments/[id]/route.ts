import { errorResponse, requireMember } from "@/lib/access";
import { getRoom, roomRevision } from "@/server/room";

export const dynamic = "force-dynamic";

/** GET /api/shipments/[id]: the whole room (timeline, documents, tasks, issues, chat, audit) for the caller's role. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id);
    if (new URL(req.url).searchParams.get("since") === roomRevision(ctx)) {
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    const room = await getRoom(ctx);
    return Response.json(room, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
