import { errorResponse, requireMember } from "@/lib/access";
import { resolveIssue } from "@/lib/ops";

/** POST /api/shipments/[id]/issues/[iid]: mark an issue resolved. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string; iid: string }> }) {
  try {
    const { id, iid } = await params;
    const ctx = await requireMember(id);
    await resolveIssue(ctx, iid);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
