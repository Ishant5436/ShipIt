import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { postMessage } from "@/lib/ops";
import { parseBody } from "@/server/room";

const Body = z.object({
  body: z.string().trim().min(1, "Write a message first").max(4000, "Keep the message under 4000 characters"),
});

/** POST /api/shipments/[id]/messages {body}: post a chat message as the signed-in member. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id);
    const body = await parseBody(req, Body);
    const msg = await postMessage(id, { type: "user", id: ctx.user._id, name: ctx.user.name, role: ctx.role }, body.body);
    return Response.json({ id: msg._id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
