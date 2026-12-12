import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { completeMilestone } from "@/lib/ops";
import { parseBody } from "@/server/room";

const Body = z.object({ note: z.string().trim().max(500).nullish() });

/** POST /api/shipments/[id]/milestones/[key] {note?}: mark a milestone done (owner role or exporter). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; key: string }> }) {
  try {
    const { id, key } = await params;
    const ctx = await requireMember(id);
    const body = await parseBody(req, Body, { allowEmpty: true });
    const m = await completeMilestone(ctx, key, body.note ? body.note : null);
    return Response.json({ key: m.key, status: m.status, doneAt: m.doneAt.toISOString() });
  } catch (err) {
    return errorResponse(err);
  }
}
