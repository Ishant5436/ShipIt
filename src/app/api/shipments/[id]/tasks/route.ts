import { z } from "zod";
import { HttpError, errorResponse, requireMember } from "@/lib/access";
import { cols } from "@/lib/db";
import { createTask, userActor } from "@/lib/ops";
import { Role } from "@/lib/types";
import { parseBody } from "@/server/room";

const Body = z.object({
  title: z.string().trim().min(1, "Give the task a title").max(200, "Keep the title under 200 characters"),
  assigneeRole: Role.exclude(["admin"]),
  assigneeId: z.string().min(1).nullish(),
  dueAt: z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)), "Due time is not a valid date")
    .nullish(),
});

/**
 * POST /api/shipments/[id]/tasks {title, assigneeRole, assigneeId?, dueAt?}: any member may add a task.
 * assigneeId must be a member of this shipment holding assigneeRole.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id);
    if (ctx.shipment.status === "closed") throw new HttpError(409, "Cannot add tasks to a closed shipment");
    const body = await parseBody(req, Body);
    if (body.assigneeId) {
      const c = await cols();
      const member = await c.members.findOne({ shipmentId: id, userId: body.assigneeId, role: body.assigneeRole });
      if (!member) throw new HttpError(400, "That partner is not in this shipment with that role");
    }
    const task = await createTask(id, userActor(ctx.user), {
      title: body.title,
      assigneeRole: body.assigneeRole,
      assigneeId: body.assigneeId ?? null,
      dueAt: body.dueAt ? new Date(body.dueAt) : null,
    });
    return Response.json({ id: task._id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
