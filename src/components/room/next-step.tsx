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
      className={cx(
        "mb-5 overflow-hidden rounded-[1.35rem] border border-[#102f3d1a] border-l-[5px] bg-paper px-5 py-5 shadow-[0_12px_32px_rgba(16,47,61,0.08)] sm:px-7 sm:py-6",
        idle ? "border-l-[#e4dccb]" : "border-l-[#287f8e]",
      )}
    >
      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#287f8e]">
        Your next step <span className="text-muted">/ {ROLE_LABEL[room.role]}</span>
      </p>
      <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="flex min-w-0 items-start gap-3">
          {idle ? (
            first.kind === "done" ? (
              <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-ok" aria-hidden />
            ) : (
              <Hourglass className="mt-1 h-5 w-5 shrink-0 text-muted" aria-hidden />
            )
          ) : null}
          <div className="min-w-0">
            <h2 id="next-step-title" className="break-words font-display text-[1.65rem] leading-tight text-ink">
              {first.title}
            </h2>
            <p className="mt-1 break-words text-[15px] text-muted">{first.detail}</p>
          </div>
        </div>
        {!idle ? (
          <Button type="button" className="h-12 w-full shrink-0 px-6 text-[15px] font-semibold text-[#e9dfcc]! sm:w-auto" onClick={() => onGo(first.section)}>
            Go to {SECTION_LABEL[first.section]}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        ) : null}
      </div>

      {rest.length > 0 ? (
        <ul className="mt-4 divide-y divide-[#102f3d14] border-t border-[#102f3d14]">
          {rest.map((a) => (
            <li key={`${a.kind}-${a.ref ?? a.title}`}>
              <button
                type="button"
                onClick={() => onGo(a.section)}
                className="group flex min-h-14 w-full items-center gap-3.5 py-2.5 text-left text-sm"
              >
                <span className={cx("h-2 w-2 shrink-0 rounded-full", a.urgent ? "bg-danger" : "bg-[#287f8e]/50")} aria-hidden />
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-semibold text-ink group-hover:text-[#1f6773]">{a.title}</span>
                  <span className="block text-xs text-muted">{a.detail}</span>
                </span>
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full border border-[#102f3d26] text-ink transition-colors group-hover:border-[#102f3d] group-hover:bg-[#102f3d] group-hover:text-[#e9dfcc]">
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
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
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden />
        <p className="text-sm text-ink-2">
          Your invite link stops working after 72 hours. Set a password to keep access to this and future shipments.
        </p>
      </div>
      {state === "sent" || state === "error" ? (
        <p role={state === "error" ? "alert" : "status"} className={cx("mt-2 text-sm", state === "error" ? "text-danger" : "text-ink")}>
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
