/**
 * App firewall: the first layer in front of every request (run by src/proxy.ts).
 * Pure and dependency-free so it is cheap per request and easy to test.
 *
 * Rules, in order:
 *  1. blocked IPs (FIREWALL_BLOCKED_IPS, comma separated) -> 403
 *  2. scanner probes (/.env, /.git, wp-admin, *.php ...)   -> 404
 *  3. unexpected HTTP methods                              -> 405
 *  4. oversized API bodies (Content-Length)               -> 413
 *  5. cross-site writes to /api (Origin is another site)   -> 403
 *  6. per-IP request rate, tighter for sign-in/sign-up/join -> 429
 *
 * This is a coarse outer layer. The authoritative checks still run in the
 * route handlers: per-email and per-IP limits stored in MongoDB, account
 * lockout, assertSameOrigin, requireMember and requireChatAccess.
 */

export type FirewallRequest = {
  method: string;
  pathname: string;
  ip: string;
  headers: { get(name: string): string | null };
};

export type FirewallDecision =
  | { action: "allow" }
  | { action: "block"; status: 403 | 404 | 405 | 413 | 429; reason: string; retryAfterSec?: number };

export const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
export const MAX_API_BODY_BYTES = 1024 * 1024; // JSON APIs
export const MAX_UPLOAD_BODY_BYTES = 4_500_000; // 4 MB file + multipart overhead; Vercel's own cap

/** Requests per minute per IP, by bucket. */
export const RATE_LIMITS = { auth: 20, api: 240, page: 300 } as const;
export type Bucket = keyof typeof RATE_LIMITS;

const PROBE = /(^|\/)\.(env|git|svn|hg|ht|aws|ssh|DS_Store)|\/wp-(admin|login|content|includes)|\.(php|asp|aspx|jsp|cgi)$|\/(phpmyadmin|cgi-bin|server-status|actuator)(\/|$)/i;

/** Paths whose callers authenticate with a bearer token, not a cookie (GitHub Actions cron). */
const MACHINE_PATHS = ["/api/agents/tick", "/api/cron/"];

export function bucketFor(pathname: string): Bucket {
  if (pathname.startsWith("/api/auth/") || pathname === "/api/join" || pathname.startsWith("/m/")) return "auth";
  if (pathname.startsWith("/api/")) return "api";
  return "page";
}

export function parseIpList(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean));
}

/** First address in X-Forwarded-For (set by the hosting proxy), else X-Real-IP. */
export function requestIp(headers: { get(name: string): string | null }): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

function isUpload(pathname: string, method: string) {
  return method === "POST" && /^\/api\/shipments\/[^/]+\/documents$/.test(pathname);
}

function crossSite(req: FirewallRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "cross-site";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return !host || new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** Fixed one-minute windows per key, kept in memory for this server process. */
export class RateWindow {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private windowMs = 60_000, private maxKeys = 50_000) {}

  hit(key: string, limit: number, now = Date.now()): { ok: boolean; retryAfterSec: number } {
    let row = this.hits.get(key);
    if (!row || row.resetAt <= now) {
      if (this.hits.size >= this.maxKeys) this.sweep(now);
      row = { count: 0, resetAt: now + this.windowMs };
      this.hits.set(key, row);
    }
    row.count += 1;
    return { ok: row.count <= limit, retryAfterSec: Math.max(1, Math.ceil((row.resetAt - now) / 1000)) };
  }

  private sweep(now: number) {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    // Still full (a flood of distinct IPs): drop the oldest half rather than grow without bound.
    if (this.hits.size >= this.maxKeys) {
      let n = 0;
      for (const k of this.hits.keys()) {
        if (n++ > this.maxKeys / 2) break;
        this.hits.delete(k);
      }
    }
  }
}

export function inspectRequest(
  req: FirewallRequest,
  opts: { blockedIps: Set<string>; limiter: RateWindow; now?: number },
): FirewallDecision {
  const { method, pathname, ip } = req;
  if (opts.blockedIps.has(ip)) return { action: "block", status: 403, reason: "blocked_ip" };
  if (PROBE.test(pathname)) return { action: "block", status: 404, reason: "probe" };
  if (!ALLOWED_METHODS.has(method)) return { action: "block", status: 405, reason: "method" };

  const isApi = pathname.startsWith("/api/");
  if (isApi) {
    const length = Number(req.headers.get("content-length") ?? "0");
    const max = isUpload(pathname, method) ? MAX_UPLOAD_BODY_BYTES : MAX_API_BODY_BYTES;
    if (Number.isFinite(length) && length > max) return { action: "block", status: 413, reason: "body_too_large" };

    const writes = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
    const machine = MACHINE_PATHS.some((p) => pathname.startsWith(p));
    if (writes && !machine && crossSite(req)) return { action: "block", status: 403, reason: "cross_site" };
  }

  const bucket = bucketFor(pathname);
  const r = opts.limiter.hit(`${bucket}:${ip}`, RATE_LIMITS[bucket], opts.now);
  if (!r.ok) return { action: "block", status: 429, reason: `rate_${bucket}`, retryAfterSec: r.retryAfterSec };
  return { action: "allow" };
}
