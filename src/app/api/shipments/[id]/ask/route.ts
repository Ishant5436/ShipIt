import { z } from "zod";
import { askShipIt } from "@/agents/ask";
import { errorResponse, requireMember } from "@/lib/access";
import { parseBody } from "@/server/room";

const Body = z.object({
  question: z.string().trim().min(1, "Type a question first").max(500, "Keep the question under 500 characters"),
});

/** POST /api/shipments/[id]/ask {question}: Ask ShipIt (AG-10), answered from this shipment's data for the caller's role. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id);
    const body = await parseBody(req, Body);
    const result = await askShipIt(ctx, body.question);
    return Response.json({ answer: result.answer, mode: result.mode });
  } catch (err) {
    return errorResponse(err);
  }
}
