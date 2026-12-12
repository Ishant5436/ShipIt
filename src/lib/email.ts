import { Resend } from "resend";
import { cols, newId } from "./db";
import { env, modes } from "./env";
import type { OutboxEmail } from "./types";

/**
 * Every email is recorded in the `outbox` collection (visible at /dev/outbox),
 * so magic links can be clicked in an offline demo. With RESEND_API_KEY set,
 * the email is also sent through Resend.
 */
export async function sendEmail(msg: { to: string; subject: string; text: string; html?: string }) {
  const { outbox } = await cols();
  const rec: OutboxEmail = {
    _id: newId(),
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    html: msg.html ?? null,
    provider: modes.resend ? "resend" : "outbox",
    status: modes.resend ? "queued" : "sent",
    error: null,
    createdAt: new Date(),
  };
  await outbox.insertOne(rec);
  if (!modes.resend) return rec;

  const resend = new Resend(env.resendKey);
  let failure: string | null;
  try {
    const { error } = await resend.emails.send({
      from: env.emailFrom,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      ...(msg.html ? { html: msg.html } : {}),
    });
    failure = error?.message ?? null;
  } catch {
    failure = "Could not reach the email provider.";
  }
  const status: OutboxEmail["status"] = failure === null ? "sent" : "failed";
  await outbox.updateOne({ _id: rec._id }, { $set: { status, error: failure } });
  return { ...rec, status, error: failure };
}
