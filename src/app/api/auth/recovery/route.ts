import { errorResponse } from "@/lib/access";
import { startSession } from "@/lib/auth";
import { completeSupabaseRecovery, flowError, readJson } from "@/lib/auth-flows";
import { assertSameOrigin, clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * Supabase mode only. After the browser sets the new password with
 * supabase-js updateUser(), it sends the access token here so ShipIt can
 * revoke older ShipIt sessions and start a new one.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await readJson(req);
    const result = await completeSupabaseRecovery(body.accessToken, clientIp(req));
    if (!result.ok) return flowError(result);
    await startSession(result.value._id);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
