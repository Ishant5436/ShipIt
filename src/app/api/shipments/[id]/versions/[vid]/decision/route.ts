import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { decideVersion } from "@/lib/ops";
import { parseBody } from "@/server/room";

const Body = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(500).nullish(),
});

/** POST /api/shipments/[id]/versions/[vid]/decision {decision, note?}: exporter approves or rejects a version. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) {
  try {
    const { id, vid } = await params;
    const ctx = await requireMember(id);
    const body = await parseBody(req, Body);
    await decideVersion(ctx, vid, body.decision, body.note ? body.note : null);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
