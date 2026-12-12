import { errorResponse, requireMember } from "@/lib/access";
import { completeTask } from "@/lib/ops";

/** POST /api/shipments/[id]/tasks/[tid]: complete a task (assignee role or exporter). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string; tid: string }> }) {
  try {
    const { id, tid } = await params;
    const ctx = await requireMember(id);
    await completeTask(ctx, tid);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
