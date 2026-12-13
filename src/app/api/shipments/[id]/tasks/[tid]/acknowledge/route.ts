import { errorResponse, requireMember } from "@/lib/access";
import { acknowledgeTask } from "@/lib/ops";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string; tid: string }> }) {
  try {
    const { id, tid } = await params;
    await acknowledgeTask(await requireMember(id), tid);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
