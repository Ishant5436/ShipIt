import { endSession } from "@/lib/auth";
import { routeError } from "../route-error";

/** Clears the session cookie. Safe to call when already signed out. */
export async function POST() {
  try {
    await endSession();
    return Response.json({ ok: true });
  } catch (err) {
    return routeError(err);
  }
}
