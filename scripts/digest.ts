/**
 * Sends the daily digest once, the same way the GitHub workflow does:
 * POST /api/cron/digest with "Authorization: Bearer $CRON_SECRET".
 *
 *   pnpm digest          (reads APP_URL and CRON_SECRET from .env.local)
 */
async function main() {
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("CRON_SECRET is not set (add it to .env.local).");
  const res = await fetch(`${appUrl}/api/cron/digest`, { method: "POST", headers: { Authorization: `Bearer ${secret}` } });
  const body: unknown = await res.json().catch(() => null);
  console.log(`POST ${appUrl}/api/cron/digest -> ${res.status}`);
  console.log(JSON.stringify(body, null, 2));
  if (!res.ok || !body || typeof body !== "object" || !("ok" in body) || body.ok !== true) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

export {}; // module scope, so main() does not clash with other scripts
