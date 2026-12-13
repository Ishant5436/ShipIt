import { timingSafeEqual } from "node:crypto";
import { runAgents } from "@/agents";
import { cols } from "@/lib/db";
import { retryWebhooks } from "@/lib/webhook";
import { secret } from "@/lib/env";

/**
 * 30-minute agent tick (AG-02). Called by .github/workflows/agents-tick.yml
 * with `Authorization: Bearer <CRON_SECRET>`. Runs every agent for each active
 * shipment, one after another, stalest health first. Returns
 * { ok, shipments, total, failed, partial, durationMs }.
 */
export const maxDuration = 60;

/** Stop starting new shipments after this long so the function finishes inside maxDuration. */
const BUDGET_MS = 45_000;

function authorized(req: Request): boolean {
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret("CRON_SECRET")}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function tick(req: Request): Promise<Response> {
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const started = Date.now();
  await retryWebhooks();
  const { shipments } = await cols();
  const active = await shipments
    .find({ status: "active" }, { projection: { _id: 1 } })
    .sort({ "health.updatedAt": 1 })
    .toArray();

  let ran = 0;
  let failed = 0;
  for (const s of active) {
    if (Date.now() - started > BUDGET_MS) break;
    try {
      await runAgents(s._id, { kind: "tick" });
      ran += 1;
    } catch (err) {
      failed += 1;
      console.error(`agent tick failed for ${s._id}:`, err);
    }
  }

  return Response.json({
    ok: failed === 0 && ran === active.length,
    shipments: ran,
    total: active.length,
    failed,
    partial: ran + failed < active.length,
    durationMs: Date.now() - started,
  });
}

export const GET = tick;
export const POST = tick;
