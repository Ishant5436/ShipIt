import { errorResponse } from "@/lib/access";
import { requireChatAccess } from "@/lib/room-codes";
import { getGuestChat } from "@/server/guest-chat";

export const dynamic = "force-dynamic";

/** GET: the chat-only view of a room (members and guests). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await requireChatAccess(id);
    return Response.json(await getGuestChat(access), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
