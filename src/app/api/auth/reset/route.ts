import { errorResponse } from "@/lib/access";
import { startSession } from "@/lib/auth";
import { flowError, readJson, resetPassword } from "@/lib/auth-flows";
import { assertSameOrigin, clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * POST { token, password } -> 200 { ok }. Sets the new password, revokes every
 * older session, and signs this browser in with a fresh session.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await readJson(req);
    const result = await resetPassword({ token: body.token, password: body.password, ip: clientIp(req) });
    if (!result.ok) return flowError(result);
    await startSession(result.value._id);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
