import { errorResponse, requireUser } from "@/lib/access";
import { readJson } from "@/lib/auth-flows";
import { joinWithCode } from "@/lib/room-codes";
import { assertSameOrigin, clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * POST { code } -> { shipmentId, as, alreadyJoined }. Signed-in users only.
 * A valid live code adds the caller to that room's chat as a guest.
 * Same-origin check, per-user and per-IP rate limits, and one error for every bad code.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { user, session } = await requireUser();
    const body = await readJson(req);
    const result = await joinWithCode(user, session, body.code, clientIp(req));
    return Response.json(result, { status: result.alreadyJoined ? 200 : 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
