import { cookies } from "next/headers";
import { errorResponse } from "@/lib/access";
import { startSession } from "@/lib/auth";
import { completeGoogleSignup, flowError, readJson } from "@/lib/auth-flows";
import { PENDING_COOKIE, unseal, type PendingGoogle } from "@/lib/google-oauth";
import { assertSameOrigin, clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

/** POST { name, org, role } with the pending Google cookie -> 201 and a session, or 400/401/409/429 { error }. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const store = await cookies();
    const pending = unseal<PendingGoogle>("pending", store.get(PENDING_COOKIE)?.value);
    if (!pending) return Response.json({ error: "Your Google sign-in expired. Continue with Google again." }, { status: 401 });
    const body = await readJson(req);
    const result = await completeGoogleSignup({ pending, name: body.name, org: body.org, role: body.role, ip: clientIp(req) });
    if (!result.ok) return flowError(result);
    store.delete(PENDING_COOKIE);
    await startSession(result.value._id);
    return Response.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
