import { HttpError, requireUser } from "@/lib/access";
import { assertSameOrigin } from "@/lib/security";
import { ServiceAction } from "@/lib/services";
import { handleService } from "@/server/services";
import { routeError } from "../auth/route-error";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { user, session } = await requireUser();
    if (session.sid) throw new HttpError(403, "Sign in with a full account");
    return Response.json(await handleService(user, ServiceAction.parse(await req.json())));
  } catch (err) {
    return routeError(err);
  }
}
