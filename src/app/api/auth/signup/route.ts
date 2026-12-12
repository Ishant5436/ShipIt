import { errorResponse } from "@/lib/access";
import { startSession } from "@/lib/auth";
import { flowError, readJson, signUp } from "@/lib/auth-flows";
import { assertSameOrigin, clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

/** POST { name, email, org, role, password } -> 201 { ok } and a session cookie, or 400/409/429 { error }. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await readJson(req);
    const result = await signUp({ name: body.name, email: body.email, org: body.org, role: body.role, password: body.password, ip: clientIp(req) });
    if (!result.ok) return flowError(result);
    await startSession(result.value._id);
    return Response.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
