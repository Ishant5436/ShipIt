import { errorResponse } from "@/lib/access";
import { startSession } from "@/lib/auth";
import { flowError, loginWithPassword, readJson } from "@/lib/auth-flows";
import { assertSameOrigin, clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

/** POST { email, password } -> 200 { ok } and a fresh session cookie, or 401/429 with one generic error. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await readJson(req);
    const result = await loginWithPassword({ email: body.email, password: body.password, ip: clientIp(req) });
    if (!result.ok) return flowError(result);
    await startSession(result.value._id);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
