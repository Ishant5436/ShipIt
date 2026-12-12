"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { KeyRound, LoaderCircle, X } from "lucide-react";
import { cx } from "@/components/ui";
import { CODE_LENGTH, formatCode, readTypedCode } from "@/lib/share-code";

/** What to tell someone about the code as they type it. */
function hintFor(raw: string): { tone: "muted" | "warn"; text: string } {
  const read = readTypedCode(raw);
  if (read.ok) return { tone: "muted", text: `Ready to join ${formatCode(read.code)}` };
  if (read.reason === "invalid_char") {
    return { tone: "warn", text: `Codes never contain ${read.chars?.join(", ") ?? "that character"}. Check it with your partner: 0, O, 1, I and L are never used.` };
  }
  if (read.reason === "long") return { tone: "warn", text: `A room code has ${CODE_LENGTH} characters. Remove the extra ones.` };
  const count = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").length;
  return { tone: "muted", text: `${count} of ${CODE_LENGTH} characters. Capitals, spaces and dashes don't matter.` };
}

/**
 * The join form used by the dialog and the empty state. POST /api/join, then
 * open the room. One plain text field: typing, pasting "TH4-USN", "th4 usn"
 * or a phone keyboard's autocorrected text all read the same way.
 */
export function JoinRoomForm({ onJoined, autoFocus = false }: { onJoined?: () => void; autoFocus?: boolean }) {
  const router = useRouter();
  const inputId = useId();
  const hintId = useId();
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const read = readTypedCode(raw);
  const hint = hintFor(raw);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!read.ok || busy) return;
    const code = read.code;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as { shipmentId?: string; error?: string };
      if (!res.ok || !data.shipmentId) {
        if (res.status === 401) setError("Your session has ended. Sign in again, then enter the code.");
        else if (res.status === 404)
          setError(`No live room uses ${formatCode(code)}. Check each character with your partner, or ask them to tap "Copy code" in the room and send it to you.`);
        else setError(data.error ?? "Could not join that room.");
        input.current?.focus();
        return;
      }
      onJoined?.();
      router.push(`/chat?shipment=${encodeURIComponent(data.shipmentId)}`);
      router.refresh();
    } catch {
      setError("Could not reach ShipIt. Check that this device is on the same network as the ShipIt server, then try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
      <label htmlFor={inputId} className="text-center font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#50676f]">
        Room code
      </label>
      <input
        ref={input}
        id={inputId}
        name="code"
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          if (error) setError(null);
        }}
        maxLength={24}
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        placeholder="K7M-4TX"
        aria-describedby={hintId}
        aria-invalid={hint.tone === "warn" || Boolean(error)}
        className="shipit-code-field h-14 w-full rounded-xl border px-4 text-center font-mono text-2xl font-medium uppercase tracking-[0.3em] placeholder:tracking-[0.3em]"
      />
      <p id={hintId} aria-live="polite" className={cx("min-h-[2.5em] text-center text-xs leading-relaxed", hint.tone === "warn" ? "text-[#8a5a14]" : "text-[#50676f]")}>
        {hint.text}
      </p>
      {error ? (
        <p role="alert" className="rounded-lg bg-[#fbe9e7] px-3 py-2 text-center text-sm text-[#9a2f2b]">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={!read.ok || busy}
        className="shipit-chat-send inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50"
      >
        {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <KeyRound aria-hidden className="size-4" />}
        {busy ? "Joining..." : "Join as guest"}
      </button>
      <p className="text-center text-xs leading-relaxed text-[#50676f]">
        Guests can read and send chat messages only. Documents, tasks, milestones and invoice values stay hidden.
      </p>
    </form>
  );
}

/** Sidebar button that opens the join dialog. */
export function JoinRoomButton({ compact = false }: { compact?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();

  const show = () => {
    setOpen(true);
    dialog.current?.showModal();
  };
  const close = () => {
    dialog.current?.close();
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        title="Join a chat room with a code"
        className={cx(
          "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[0.85rem] border border-[#e9dfcc] bg-white text-sm font-semibold text-[#1f6773] hover:border-[#287f8e]",
          compact ? "size-11" : "px-3",
        )}
      >
        <KeyRound aria-hidden className="size-4" />
        {compact ? <span className="sr-only">Join with a code</span> : "Join with a code"}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-[1.25rem] border border-[#e9dfcc] bg-white p-0 text-[#102f3d] shadow-[0_24px_60px_rgba(19,49,79,0.18)] backdrop:bg-[#102f3d]/30"
      >
        <div className="p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <h2 id={titleId} className="font-display text-2xl leading-tight">Join a chat room</h2>
              <p className="mt-1 text-sm text-[#50676f]">Enter the 6-character code a shipment partner shared with you.</p>
            </div>
            <button type="button" onClick={close} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-full text-[#50676f] hover:bg-[#f3ede1]">
              <X aria-hidden className="size-4" />
            </button>
          </div>
          {open ? <JoinRoomForm autoFocus onJoined={close} /> : null}
        </div>
      </dialog>
    </>
  );
}
