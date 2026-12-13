/**
 * Runs the 30-minute agent tick once, the same way GitHub Actions does:
 * POST /api/agents/tick with "Authorization: Bearer $CRON_SECRET".
 * Use it in a demo to make the Coordinator nudge overdue tasks right now.
 *
 *   pnpm tick            (reads APP_URL and CRON_SECRET from .env.local)
 */
async function main() {
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("CRON_SECRET is not set (add it to .env.local).");

  const res = await fetch(`${appUrl}/api/agents/tick`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body: unknown = await res.json().catch(() => null);
  console.log(`POST ${appUrl}/api/agents/tick -> ${res.status}`);
  console.log(JSON.stringify(body, null, 2));
  if (!res.ok || !body || typeof body !== "object" || !("ok" in body) || body.ok !== true) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

export {}; // module scope, so main() does not clash with other scripts
