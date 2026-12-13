import { cols } from "./db";
import { createHash, createHmac } from "node:crypto";
import { after } from "next/server";
import type { AuditEvent } from "./types";

// The operator chooses a single trusted receiver for this installation.
export function webhookEnabled() {
  return !!process.env.SHIPIT_WEBHOOK_URL?.startsWith("https://") && (process.env.SHIPIT_WEBHOOK_SECRET?.length ?? 0) >= 32;
}

export function webhookPayload<T extends Pick<AuditEvent, "_id" | "shipmentId" | "action" | "at">>(event: T, secret: string) {
  const body = JSON.stringify({ id: event._id, shipmentId: event.shipmentId, action: event.action, at: event.at });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  return { body, signature };
}

const destination = () => createHash("sha256").update(process.env.SHIPIT_WEBHOOK_URL!).digest("hex");

async function deliver(id: string) {
  const { webhooks } = await cols();
  const now = new Date();
  // A lease allows another invocation to recover an interrupted delivery.
  const job = await webhooks.findOneAndUpdate(
    { _id: id, destination: destination(), nextAttempt: { $lte: now } },
    { $inc: { attempts: 1 }, $set: { nextAttempt: new Date(now.getTime() + 60_000) } },
    { returnDocument: "after" },
  );
  if (!job) return;
  const { body, signature } = webhookPayload(job, process.env.SHIPIT_WEBHOOK_SECRET!);
  try {
    const res = await fetch(process.env.SHIPIT_WEBHOOK_URL!, {
      method: "POST", body, redirect: "error", signal: AbortSignal.timeout(3000),
      headers: { "Content-Type": "application/json", "X-ShipIt-Signature": "sha256=" + signature },
    });
    await res.body?.cancel();
    if (res.ok) {
      await webhooks.deleteOne({ _id: id, attempts: job.attempts });
      return;
    }
  } catch { /* Receiver URLs and credentials must stay out of logs. */ }
  const delay = Math.min(86400000, 60_000 * 2 ** Math.min(job.attempts, 11));
  await webhooks.updateOne({ _id: id, attempts: job.attempts }, { $set: { nextAttempt: new Date(Date.now() + delay) } });
  console.warn("Webhook deferred", id);
}

export async function retryWebhooks() {
  if (!webhookEnabled()) return;
  const { webhooks } = await cols();
  const due = await webhooks.find({ destination: destination(), nextAttempt: { $lte: new Date() } },
    { projection: { _id: 1 } }).sort({ nextAttempt: 1 }).limit(10).toArray();
  await Promise.all(due.map(job => deliver(job._id)));
}

export async function enqueueWebhook(event: AuditEvent) {
  if (!event.shipmentId || !webhookEnabled()) return;
  const { _id, shipmentId, action, at } = event;
  const { webhooks } = await cols();
  await webhooks.updateOne({ _id }, { $setOnInsert: {
    shipmentId, action, at, destination: destination(), attempts: 0, nextAttempt: new Date(),
  } }, { upsert: true });
  try { after(() => deliver(_id)); } catch { await deliver(_id); }
}
