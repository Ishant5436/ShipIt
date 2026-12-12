import { NextResponse, type NextRequest } from "next/server";
import { RateWindow, inspectRequest, parseIpList, requestIp } from "@/lib/firewall";

/**
 * Next.js 16 Proxy (formerly Middleware): runs the app firewall before every
 * page and API request. See src/lib/firewall.ts for the rules.
 */
const g = globalThis as unknown as { __shipitFirewall?: RateWindow };
const limiter = (g.__shipitFirewall ??= new RateWindow());
const blockedIps = parseIpList(process.env.FIREWALL_BLOCKED_IPS);

const MESSAGES: Record<number, string> = {
  403: "Request blocked",
  404: "Not found",
  405: "Method not allowed",
  413: "Request body too large",
  429: "Too many requests. Slow down and try again shortly.",
};

export function proxy(request: NextRequest) {
  if (process.env.FIREWALL === "off") return NextResponse.next();
  const ip = requestIp(request.headers);
  const decision = inspectRequest(
    { method: request.method, pathname: request.nextUrl.pathname, ip, headers: request.headers },
    { blockedIps, limiter },
  );
  if (decision.action === "allow") return NextResponse.next();

  if (decision.status !== 404) {
    console.warn(`[firewall] ${decision.status} ${decision.reason} ${request.method} ${request.nextUrl.pathname}`);
  }
  const headers: Record<string, string> = { "Cache-Control": "no-store", "X-Firewall": decision.reason };
  if (decision.retryAfterSec) headers["Retry-After"] = String(decision.retryAfterSec);
  return NextResponse.json({ error: MESSAGES[decision.status] }, { status: decision.status, headers });
}

export const config = {
  // Everything except Next's own assets and static files from /public.
  matcher: ["/((?!_next/|favicon\\.ico$|media/|.*\\.(?:webp|png|jpe?g|svg|ico|woff2?)$).*)"],
};
