import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { HttpError } from "@/lib/access";
import { startSession } from "@/lib/auth";
import { cols } from "@/lib/db";
import { env, modes } from "@/lib/env";
import { routeError } from "../route-error";

const Body = z.object({ accessToken: z.string().min(10, "accessToken is required") });

/**
 * Exchanges a Supabase access token for a ShipIt session cookie. The token is
 * verified with Supabase, then matched to a ShipIt user by lowercase email;
 * people who were never invited get a 403.
 */
export async function POST(req: Request) {
  try {
    if (!modes.supabaseAuth) throw new HttpError(403, "Supabase Auth is not configured");
    const { accessToken } = Body.parse(await req.json());

    const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser(accessToken);
    const authUser = data.user;
    if (error || !authUser?.email) throw new HttpError(401, "Could not verify the sign-in link");
    if (!authUser.email_confirmed_at) throw new HttpError(401, "This email address is not confirmed");

    const { users } = await cols();
    const user = await users.findOne({ email: authUser.email.toLowerCase() });
    if (!user) throw new HttpError(403, "This email has not been invited to ShipIt");

    await users.updateOne({ _id: user._id }, { $set: { supabaseId: authUser.id } });
    await startSession(user._id);
    return Response.json({ ok: true });
  } catch (err) {
    return routeError(err);
  }
}
