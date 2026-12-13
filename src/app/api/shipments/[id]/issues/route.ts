import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { dispatch, flagIssue, userActor } from "@/lib/ops";
import { parseBody } from "@/server/room";

const Input = z.object({
  title: z.string().trim().min(3).max(150),
  detail: z.string().trim().min(1).max(1500),
  severity: z.enum(["low", "medium", "high"]),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { user } = await requireMember(id);
    const input = await parseBody(req, Input);
    const issue = await flagIssue(id, userActor(user), { ...input, kind: "other" });
    dispatch(id, { kind: "issue.flagged", ref: issue._id, actorId: user._id });
    return Response.json({ id: issue._id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
