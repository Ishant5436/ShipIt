"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle2, Hourglass, KeyRound } from "lucide-react";
import { Button, cx } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import { useRoom } from "./room-context";
import type { TabId } from "./section-nav";

const SECTION_LABEL: Record<TabId, string> = {
  timeline: "Timeline",
  documents: "Documents",
  tasks: "Tasks",
  chat: "Chat",
  partners: "Partners",
  activity: "Activity",
  quotes: "Quotes",
};

/**
 * "Your next step": the role-specific guidance at the top of the room
 * (lib/flows nextActions). A transporter on a phone sees "Mark Cargo picked
 * up done" first, the exporter sees decisions and fixes, a partner with
 * nothing to do sees who the shipment is waiting on.
 */
export function NextStep({ onGo }: { onGo: (tab: TabId) => void }) {
  const { room } = useRoom();
  const [first, ...rest] = room.nextActions;
  if (!first) return null;
  const idle = first.kind === "wait" || first.kind === "done";

  return (
    <section
      aria-labelledby="next-step-title"
      className={cx("mb-5 rounded-2xl border p-4 sm:p-5", idle ? "border-rose bg-paper" : "border-brand/50 bg-paper")}
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-brand">
        Your next step <span className="text-muted">/ {ROLE_LABEL[room.role]}</span>
      </p>
      <div className="mt-2 flex items-start gap-3">
        {idle ? (
          first.kind === "done" ? (
            <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-ok" aria-hidden />
          ) : (
            <Hourglass className="mt-1 h-5 w-5 shrink-0 text-muted" aria-hidden />
          )
        ) : null}
        <div className="min-w-0">
          <h2 id="next-step-title" className="break-words font-display text-2xl leading-tight text-ink">
            {first.title}
          </h2>
          <p className="mt-1 break-words text-sm text-ink-2">{first.detail}</p>
        </div>
      </div>
      {!idle ? (
        <Button type="button" className="mt-4 h-12 w-full text-base sm:w-auto" onClick={() => onGo(first.section)}>
          Go to {SECTION_LABEL[first.section]}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      ) : null}

      {rest.length > 0 ? (
        <ul className="mt-4 divide-y divide-rose/70 border-t border-rose/70">
          {rest.map((a) => (
            <li key={`${a.kind}-${a.ref ?? a.title}`}>
              <button
                type="button"
                onClick={() => onGo(a.section)}
                className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm hover:text-brand"
              >
                <span className={cx("h-2 w-2 shrink-0 rounded-full", a.urgent ? "bg-brand" : "bg-rose")} aria-hidden />
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-medium text-ink">{a.title}</span>
                  <span className="block text-xs text-muted">{a.detail}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {room.needsPassword ? <SetPasswordPrompt email={room.me.email} /> : null}
    </section>
  );
}

/**
 * Magic links expire after 72 hours. Instead of letting a (possibly
 * forwarded) link set a password directly, we email a single-use reset link
 * to the person's own address, using the same tested reset flow.
 */
function SetPasswordPrompt({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");

  async function send() {
    setState("busy");
    try {
      const res = await fetch("/api/auth/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      setMessage(res.ok ? `We emailed ${email} a link to set your password. It works once, for 30 minutes.` : (data.error ?? "Could not send the email."));
      setState(res.ok ? "sent" : "error");
    } catch {
      setMessage("Could not reach ShipIt. Try again.");
      setState("error");
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-rose bg-cream/70 p-3">
      <div className="flex items-start gap-2">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
        <p className="text-sm text-ink-2">
          Your invite link stops working after 72 hours. Set a password to keep access to this and future shipments.
        </p>
      </div>
      {state === "sent" || state === "error" ? (
        <p role={state === "error" ? "alert" : "status"} className={cx("mt-2 text-sm", state === "error" ? "text-brand" : "text-ink")}>
          {message}
          {state === "sent" && process.env.NODE_ENV !== "production" ? " (Local demo: open /dev/outbox.)" : null}
        </p>
      ) : (
        <Button type="button" variant="secondary" className="mt-3 w-full sm:w-auto" disabled={state === "busy"} onClick={() => void send()}>
          {state === "busy" ? "Sending..." : "Email me a link to set a password"}
        </Button>
      )}
    </div>
  );
}
