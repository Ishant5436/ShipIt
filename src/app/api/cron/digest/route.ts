import { timingSafeEqual } from "node:crypto";
import { secret } from "@/lib/env";
import { sendDigests } from "@/server/digest";

export const maxDuration = 60;

function authorized(req: Request): boolean {
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret("CRON_SECRET")}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Daily digest, called by GitHub Actions with "Authorization: Bearer $CRON_SECRET". */
async function handle(req: Request) {
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const started = Date.now();
  const result = await sendDigests();
  return Response.json({ ok: !result.failed, ...result, durationMs: Date.now() - started });
}

export const GET = handle;
export const POST = handle;
