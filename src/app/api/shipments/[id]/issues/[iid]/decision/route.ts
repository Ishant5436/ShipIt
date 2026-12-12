import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { decideProposedChange } from "@/lib/ops";
import { parseBody } from "@/server/room";

const Body = z.object({ approve: z.boolean() });

/** POST /api/shipments/[id]/issues/[iid]/decision {approve}: the exporter decides an agent-proposed change (AG-09). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; iid: string }> }) {
  try {
    const { id, iid } = await params;
    const ctx = await requireMember(id);
    const body = await parseBody(req, Body);
    await decideProposedChange(ctx, iid, body.approve);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
