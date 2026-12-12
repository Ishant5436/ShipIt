import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { startSession } from "@/lib/auth";
import { signInWithGoogle } from "@/lib/auth-flows";
import { audit } from "@/lib/audit";
import {
  FLOW_COOKIE,
  GoogleAuthError,
  PENDING_COOKIE,
  PENDING_TTL_SEC,
  exchangeCode,
  flowCookieOptions,
  sameToken,
  seal,
  unseal,
  verifyIdToken,
  type FlowState,
  type PendingGoogle,
} from "@/lib/google-oauth";
import { clientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

const fail = (intent: string, code: string) => `/${intent === "signup" ? "signup" : "login"}?error=${code}`;

/**
 * Google sends the browser back here. Every failure lands on the sign-in (or
 * sign-up) page with a short error code; nothing from Google is echoed back.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const store = await cookies();
  const flow = unseal<FlowState>("flow", store.get(FLOW_COOKIE)?.value);
  store.delete(FLOW_COOKIE); // one use only
  const ip = clientIp(req);
  const actor = { type: "system" as const, id: "auth", name: "Sign-in" };

  let target: string;
  try {
    if (!flow) {
      target = "/login?error=google_expired";
    } else if (url.searchParams.get("error")) {
      target = fail(flow.intent, "google_cancelled");
    } else {
      const state = url.searchParams.get("state") ?? "";
      const code = url.searchParams.get("code") ?? "";
      if (!code || !state || !sameToken(state, flow.state)) {
        await audit(null, actor, "auth.google.failure", { ip, reason: "state" });
        target = fail(flow.intent, "google_failed");
      } else {
        const idToken = await exchangeCode(code, flow.verifier);
        const claims = await verifyIdToken(idToken, { nonce: flow.nonce });
        const result = await signInWithGoogle(claims, ip);
        if (!result.ok) {
          target = fail(flow.intent, result.status === 403 ? "google_admin" : result.status === 409 ? "google_linked" : result.status === 429 ? "google_rate" : "google_failed");
        } else if (result.value) {
          await startSession(result.value._id);
          target = "/chat";
        } else {
          const pending: PendingGoogle = { sub: claims.sub, email: claims.email, name: claims.name };
          store.set(PENDING_COOKIE, seal("pending", pending, PENDING_TTL_SEC), flowCookieOptions(PENDING_TTL_SEC));
          target = "/signup/google";
        }
      }
    }
  } catch (err) {
    if (!(err instanceof GoogleAuthError)) throw err;
    await audit(null, actor, "auth.google.failure", { ip, reason: err.code });
    target = fail(flow?.intent ?? "login", err.code === "unverified_email" ? "google_unverified" : "google_failed");
  }
  // redirect() throws, so it stays outside the try block.
  redirect(target);
}
