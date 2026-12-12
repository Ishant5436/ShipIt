import { errorResponse } from "@/lib/access";
import { flowError, readJson, requestPasswordReset } from "@/lib/auth-flows";
import { assertSameOrigin, clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

/** POST { email } -> 200 { message } whether or not the account exists. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await readJson(req);
    const result = await requestPasswordReset({ email: body.email, ip: clientIp(req) });
    if (!result.ok) return flowError(result);
    return Response.json({ message: result.value }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
