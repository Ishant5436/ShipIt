import { networkInterfaces } from "node:os";
import { env } from "./env";

/**
 * Base URL for links that go to other people: partner invites, password
 * resets and emails.
 *
 * In production this is always APP_URL.
 *
 * In development, "localhost" in a link is useless to a partner: on their
 * laptop it means their own computer. So the link uses the address the person
 * is using ShipIt from, and a loopback address (localhost, 127.0.0.1) is
 * swapped for this machine's network address (for example 192.168.1.20:3000),
 * which other devices on the same Wi-Fi can open (next.config.ts allows them).
 * A tunnel or LAN address in APP_URL or the browser is kept as it is.
 */
export function publicBaseUrl(viewerOrigin?: string | null): string {
  const configured = env.appUrl.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") return configured;

  const viewer = httpOrigin(viewerOrigin);
  if (viewer) {
    const url = new URL(viewer);
    if (!isLoopbackHost(url.hostname)) return viewer;
    const lan = lanAddress();
    return lan ? `${url.protocol}//${lan}${url.port ? `:${url.port}` : ""}` : viewer;
  }

  const fromEnv = httpOrigin(configured);
  if (fromEnv && !isLoopbackHost(new URL(fromEnv).hostname)) return fromEnv;
  // APP_URL may name a port the dev server is not on; Next sets PORT at start-up.
  const port = process.env.PORT?.trim() || (fromEnv ? new URL(fromEnv).port : "") || "3000";
  const lan = lanAddress();
  return lan ? `http://${lan}:${port}` : `http://localhost:${port}`;
}

export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "0.0.0.0" || h.startsWith("127.");
}

/** This machine's first private IPv4 address (Wi-Fi or Ethernet), if it has one. */
export function lanAddress(): string | null {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) return a.address;
    }
  }
  return null;
}

function httpOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}
