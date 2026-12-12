import { errorResponse, requireMember } from "@/lib/access";
import { acceptQuote } from "@/lib/ops";

/** POST /api/shipments/[id]/quotes/[qid]/accept: the exporter picks a quote; it becomes the freight rate. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string; qid: string }> }) {
  try {
    const { id, qid } = await params;
    const ctx = await requireMember(id, ["exporter"]);
    await acceptQuote(ctx, qid);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
