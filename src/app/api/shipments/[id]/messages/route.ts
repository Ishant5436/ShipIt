import { z } from "zod";
import { answerGeminiMention, GEMINI_AUTHOR } from "@/agents/chat-gemini";
import { reportAgentError } from "@/agents/ai";
import { errorResponse } from "@/lib/access";
import { requireChatAccess } from "@/lib/room-codes";
import { parseGeminiMention } from "@/lib/gemini-chat";
import { postMessage } from "@/lib/ops";
import { parseBody } from "@/server/room";

const Body = z.object({
  body: z.string().trim().min(1, "Write a message first").max(4000, "Keep the message under 4000 characters"),
});

/** POST /api/shipments/[id]/messages {body}: post a chat message as a member or a chat-only guest. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await requireChatAccess(id);
    const body = await parseBody(req, Body);
    const role = access.kind === "member" ? access.ctx.role : "guest";
    const msg = await postMessage(id, { type: "user", id: access.user._id, name: access.user.name, role }, body.body);
    // Guests cannot ask Gemini: its answers draw on shipment data guests may not see.
    const question = access.kind === "member" ? parseGeminiMention(body.body) : null;
    if (question !== null && access.kind === "member") {
      const ctx = access.ctx;
      try {
        const answer = await answerGeminiMention(ctx, question);
        await postMessage(id, GEMINI_AUTHOR, answer);
      } catch (err) {
        // The original message is already saved. Never make the client resend it.
        await reportAgentError(id, "gemini", "post chat reply", err);
        return Response.json({ id: msg._id, geminiReplied: false }, { status: 201 });
      }
    }
    return Response.json({ id: msg._id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
