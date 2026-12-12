import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseWs = supabase.replace(/^http/, "ws");
// Map tiles for the route map (OpenStreetMap by default; set NEXT_PUBLIC_MAP_TILE_URL to change).
const tileUrl = process.env.NEXT_PUBLIC_MAP_TILE_URL ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const tileOrigin = (() => {
  try {
    return new URL(tileUrl.replace(/\{[a-z]\}/g, "a")).origin.replace("//a.", "//*.");
  } catch {
    return "";
  }
})();

/**
 * CSP without nonces (see node_modules/next/dist/docs/01-app/02-guides/
 * content-security-policy.md, "Without Nonces"): nonces would force every
 * page to render dynamically. The policy still blocks framing, plugins,
 * <base> hijacking, cross-site form posts and connections to unknown hosts.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data:${tileOrigin ? ` ${tileOrigin}` : ""}`,
  "font-src 'self'",
  `connect-src 'self'${supabase ? ` ${supabase} ${supabaseWs}` : ""}`,
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Only on https deployments; on a plain-http `pnpm start` it would break asset loads.
  ...(!isDev && (process.env.APP_URL ?? "").startsWith("https://") ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Reset and magic-link tokens live in URLs; never leak them via Referer.
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  // cacheComponents is off on purpose: almost every ShipIt page reads the
  // session cookie, which cacheComponents only allows inside <Suspense>.
  poweredByHeader: false,
  experimental: {
    // src/proxy.ts (the firewall) buffers request bodies; uploads go up to 10 MB plus form overhead.
    proxyClientMaxBodySize: "11mb",
  },
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Auth pages and APIs must never be cached by a browser or CDN.
      { source: "/api/auth/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      { source: "/reset-password", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
