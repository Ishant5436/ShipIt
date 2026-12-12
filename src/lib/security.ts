import { createHash } from "node:crypto";
import { cols } from "./db";
import { env } from "./env";
import { HttpError } from "./access";

/**
 * CSRF defence for cookie-authenticated POSTs, on top of SameSite=Lax:
 * a browser always sends Origin on cross-site POSTs, so reject any Origin
 * that is not this app. Requests without Origin (curl, server-to-server)
 * are allowed only when Sec-Fetch-Site does not say "cross-site".
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (origin) {
    if (!allowedOrigins(req).has(origin)) throw new HttpError(403, "Cross-site request blocked");
    return;
  }
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") throw new HttpError(403, "Cross-site request blocked");
}

function allowedOrigins(req: Request): Set<string> {
  const set = new Set<string>([new URL(env.appUrl).origin, new URL(req.url).origin]);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host) {
    const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
    set.add(`${proto}://${host}`);
  }
  return set;
}

/**
 * Client IP for rate limiting. On Vercel the platform sets x-forwarded-for;
 * elsewhere it can be spoofed, which is why every limit is also keyed by email.
 */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "unknown";
}

export type RateResult = { ok: boolean; count: number; retryAfterSec: number };

/**
 * Fixed-window counter stored in MongoDB (an in-memory map would reset on
 * every serverless cold start). One atomic pipeline update both increments
 * and restarts an expired window; a TTL index removes old rows.
 * Keys are hashed so emails and IPs are not stored in clear text.
 */
export async function rateLimit(key: string, limit: number, windowSec: number, now = new Date()): Promise<RateResult> {
  const { rateLimits } = await cols();
  const id = createHash("sha256").update(key).digest("hex");
  const live = { $gt: ["$expireAt", now] };
  const doc = await rateLimits.findOneAndUpdate(
    { _id: id },
    [
      {
        $set: {
          count: { $cond: [live, { $add: ["$count", 1] }, 1] },
          expireAt: { $cond: [live, "$expireAt", new Date(now.getTime() + windowSec * 1000)] },
        },
      },
    ],
    { upsert: true, returnDocument: "after" },
  );
  const count = doc?.count ?? 1;
  const expireAt = doc?.expireAt ?? new Date(now.getTime() + windowSec * 1000);
  return {
    ok: count <= limit,
    count,
    retryAfterSec: Math.max(1, Math.ceil((expireAt.getTime() - now.getTime()) / 1000)),
  };
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  return e;
}
