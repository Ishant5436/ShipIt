import { describe, expect, it } from "vitest";
import { RATE_LIMITS, RateWindow, bucketFor, inspectRequest, parseIpList, requestIp, type FirewallRequest } from "../src/lib/firewall";

function req(over: Partial<FirewallRequest> & { h?: Record<string, string> } = {}): FirewallRequest {
  const h = { host: "app.test", ...(over.h ?? {}) };
  return {
    method: over.method ?? "GET",
    pathname: over.pathname ?? "/chat",
    ip: over.ip ?? "1.2.3.4",
    headers: { get: (n: string) => h[n.toLowerCase() as keyof typeof h] ?? null },
  };
}
const opts = (blocked = "") => ({ blockedIps: parseIpList(blocked), limiter: new RateWindow() });

describe("firewall", () => {
  it("allows normal page and API traffic", () => {
    expect(inspectRequest(req(), opts()).action).toBe("allow");
    expect(inspectRequest(req({ method: "POST", pathname: "/api/join", h: { origin: "https://app.test" } }), opts()).action).toBe("allow");
  });

  it("blocks listed IPs", () => {
    expect(inspectRequest(req({ ip: "9.9.9.9" }), opts("8.8.8.8, 9.9.9.9"))).toMatchObject({ status: 403, reason: "blocked_ip" });
  });

  it("hides scanner probes behind 404", () => {
    for (const p of ["/.env", "/.git/config", "/wp-admin/install.php", "/index.php", "/phpmyadmin"]) {
      expect(inspectRequest(req({ pathname: p }), opts())).toMatchObject({ status: 404 });
    }
    expect(inspectRequest(req({ pathname: "/environment" }), opts()).action).toBe("allow");
  });

  it("rejects unexpected methods", () => {
    expect(inspectRequest(req({ method: "TRACE" }), opts())).toMatchObject({ status: 405 });
  });

  it("caps API bodies, with a larger limit for document uploads", () => {
    const big = { origin: "https://app.test", "content-length": String(2 * 1024 * 1024) };
    expect(inspectRequest(req({ method: "POST", pathname: "/api/shipments/s1/messages", h: big }), opts())).toMatchObject({ status: 413 });
    expect(inspectRequest(req({ method: "POST", pathname: "/api/shipments/s1/documents", h: big }), opts()).action).toBe("allow");
  });

  it("blocks cross-site writes to the API but not reads or cron", () => {
    const evil = { origin: "https://evil.example" };
    expect(inspectRequest(req({ method: "POST", pathname: "/api/join", h: evil }), opts())).toMatchObject({ status: 403, reason: "cross_site" });
    expect(inspectRequest(req({ method: "POST", pathname: "/api/auth/signup", h: { "sec-fetch-site": "cross-site" } }), opts())).toMatchObject({ status: 403 });
    expect(inspectRequest(req({ pathname: "/api/shipments", h: evil }), opts()).action).toBe("allow");
    expect(inspectRequest(req({ method: "POST", pathname: "/api/agents/tick" }), opts()).action).toBe("allow");
  });

  it("rate limits sign-in, sign-up and join tightly per IP", () => {
    const o = opts();
    const login = () => inspectRequest(req({ method: "POST", pathname: "/api/auth/login", h: { origin: "https://app.test" } }), o);
    for (let i = 0; i < RATE_LIMITS.auth; i++) expect(login().action).toBe("allow");
    const blocked = login();
    expect(blocked).toMatchObject({ status: 429, reason: "rate_auth" });
    expect(blocked.action === "block" && blocked.retryAfterSec).toBeGreaterThan(0);
    // Another IP is unaffected.
    expect(inspectRequest(req({ method: "POST", pathname: "/api/auth/login", ip: "5.6.7.8", h: { origin: "https://app.test" } }), o).action).toBe("allow");
  });

  it("opens a fresh window after a minute", () => {
    const w = new RateWindow(60_000);
    expect(w.hit("k", 1, 0).ok).toBe(true);
    expect(w.hit("k", 1, 1_000).ok).toBe(false);
    expect(w.hit("k", 1, 61_000).ok).toBe(true);
  });

  it("buckets and client IPs", () => {
    expect(bucketFor("/api/auth/login")).toBe("auth");
    expect(bucketFor("/api/join")).toBe("auth");
    expect(bucketFor("/api/shipments")).toBe("api");
    expect(bucketFor("/chat")).toBe("page");
    expect(requestIp(req({ h: { "x-forwarded-for": "10.0.0.1, 172.16.0.1" } }).headers)).toBe("10.0.0.1");
    expect(requestIp(req().headers)).toBe("unknown");
  });
});
