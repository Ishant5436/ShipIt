import { z } from "zod";
import { HttpError } from "@/lib/access";
import { startSession } from "@/lib/auth";
import { cols } from "@/lib/db";
import { modes } from "@/lib/env";
import { assertSameOrigin } from "@/lib/security";
import { routeError } from "../route-error";

const Body = z.object({ userId: z.string().min(1, "userId is required") });

/** Demo sign-in: pick a seeded user, no password. Only exists when DEMO_LOGIN=on. */
export async function POST(req: Request) {
  try {
    if (!modes.demoLogin) throw new HttpError(404, "Not found");
    assertSameOrigin(req);
    const { userId } = Body.parse(await req.json());
    const { users } = await cols();
    const user = await users.findOne({ _id: userId });
    if (!user) throw new HttpError(404, "Unknown user");
    await startSession(user._id);
    return Response.json({ ok: true });
  } catch (err) {
    return routeError(err);
  }
}
