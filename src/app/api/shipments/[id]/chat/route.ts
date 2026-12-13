import { errorResponse } from "@/lib/access";
import { requireChatAccess } from "@/lib/room-codes";
import { getGuestChat, guestRevision } from "@/server/guest-chat";

export const dynamic = "force-dynamic";

/** GET: the chat-only view of a room (members and guests). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await requireChatAccess(id);
    if (new URL(req.url).searchParams.get("since") === guestRevision(access)) {
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    return Response.json(await getGuestChat(access), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
