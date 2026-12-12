import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  FLOW_COOKIE,
  FLOW_TTL_SEC,
  authorizationUrl,
  flowCookieOptions,
  googleConfigured,
  randomToken,
  seal,
  type FlowState,
} from "@/lib/google-oauth";

export const dynamic = "force-dynamic";

/** GET /api/auth/google/start?intent=login|signup -> 302 to Google with state, nonce and PKCE. */
export async function GET(req: Request) {
  if (!googleConfigured()) redirect("/login?error=google_unavailable");
  const intent = new URL(req.url).searchParams.get("intent") === "signup" ? "signup" : "login";
  const flow: FlowState = { state: randomToken(), nonce: randomToken(), verifier: randomToken(48), intent };
  const store = await cookies();
  store.set(FLOW_COOKIE, seal("flow", flow, FLOW_TTL_SEC), flowCookieOptions(FLOW_TTL_SEC));
  redirect(authorizationUrl(flow));
}
