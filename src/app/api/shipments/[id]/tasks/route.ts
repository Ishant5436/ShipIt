import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { createTask, userActor } from "@/lib/ops";
import { Role } from "@/lib/types";
import { parseBody } from "@/server/room";

const Body = z.object({
  title: z.string().trim().min(1, "Give the task a title").max(200, "Keep the title under 200 characters"),
  assigneeRole: Role.exclude(["admin"]),
  dueAt: z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)), "Due time is not a valid date")
    .nullish(),
});

/** POST /api/shipments/[id]/tasks {title, assigneeRole, dueAt?}: any member may add a task. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id);
    const body = await parseBody(req, Body);
    const task = await createTask(id, userActor(ctx.user), {
      title: body.title,
      assigneeRole: body.assigneeRole,
      dueAt: body.dueAt ? new Date(body.dueAt) : null,
    });
    return Response.json({ id: task._id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
