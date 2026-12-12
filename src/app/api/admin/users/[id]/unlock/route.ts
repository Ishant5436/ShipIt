import { HttpError, errorResponse, requireUser } from "@/lib/access";
import { audit } from "@/lib/audit";
import { cols } from "@/lib/db";
import { userActor } from "@/lib/ops";
import { assertSameOrigin } from "@/lib/security";

/** POST: an admin clears a sign-in lockout (failed count and lock time). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { user, session } = await requireUser();
    if (user.role !== "admin" || session.sid) throw new HttpError(403, "Admins only");
    const { id } = await params;
    const c = await cols();
    const res = await c.credentials.updateOne({ _id: id }, { $set: { failedCount: 0, lockedUntil: null } });
    if (res.matchedCount === 0) throw new HttpError(404, "No password set for this person");
    await audit(null, userActor(user), "admin.unlock", { userId: id });
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
