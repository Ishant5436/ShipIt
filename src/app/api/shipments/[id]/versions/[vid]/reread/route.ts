import { errorResponse, requireMember } from "@/lib/access";
import { rereadVersion } from "@/lib/ops";
import { assertSameOrigin } from "@/lib/security";

/**
 * POST /api/shipments/[id]/versions/[vid]/reread: reads the latest version
 * again, after "Needs review", a failed read, or a read cut off mid-way.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) {
  try {
    assertSameOrigin(req);
    const { id, vid } = await params;
    const ctx = await requireMember(id);
    await rereadVersion(ctx, vid);
    return Response.json({ ok: true }, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}
