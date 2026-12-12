"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { KeyRound, LoaderCircle, X } from "lucide-react";
import { cx } from "@/components/ui";

const LENGTH = 6;
const ALLOWED = /[2-9A-HJ-NP-Z]/; // same alphabet as lib/room-codes.ts (no 0, O, 1, I, L)

/** Six single-character boxes; paste "K7Q-4MX" anywhere and it fills them all. */
function CodeInput({ value, onChange, labelId }: { value: string[]; onChange: (v: string[]) => void; labelId: string }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // Keystrokes can arrive faster than React re-renders: always build on the latest code.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const commit = (next: string[]) => {
    latest.current = next;
    onChange(next);
  };

  const setFrom = (start: number, raw: string) => {
    const chars = raw.toUpperCase().split("").filter((c) => ALLOWED.test(c));
    if (chars.length === 0) return;
    const next = [...latest.current];
    let i = start;
    for (const c of chars) {
      if (i >= LENGTH) break;
      next[i++] = c;
    }
    commit(next);
    refs.current[Math.min(i, LENGTH - 1)]?.focus();
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !latest.current[i] && i > 0) {
      const next = [...latest.current];
      next[i - 1] = "";
      commit(next);
      refs.current[i - 1]?.focus();
      e.preventDefault();
    } else if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === "ArrowRight" && i < LENGTH - 1) refs.current[i + 1]?.focus();
  };

  return (
    <div role="group" aria-labelledby={labelId} className="flex items-center justify-center gap-1.5 sm:gap-2">
      {value.map((c, i) => (
        <span key={i} className="contents">
          {i === 3 ? <span aria-hidden className="px-0.5 text-lg font-semibold text-[#a3b3b8]">-</span> : null}
          <input
            ref={(el) => {
              refs.current[i] = el;
            }}
            value={c}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-label={`Character ${i + 1} of ${LENGTH}`}
            onChange={(e) => {
              const v = e.target.value;
              const old = latest.current[i];
              if (!v) {
                const next = [...latest.current];
                next[i] = "";
                commit(next);
              } else {
                // Typing into a filled box: keep only what is new, and let extra characters flow on.
                setFrom(i, old && v.length > 1 && v.startsWith(old) ? v.slice(old.length) : v);
              }
            }}
            onPaste={(e: ClipboardEvent<HTMLInputElement>) => {
              e.preventDefault();
              setFrom(i, e.clipboardData.getData("text"));
            }}
            onKeyDown={(e) => onKey(i, e)}
            placeholder=" "
            className="shipit-code-box size-11 rounded-xl text-center text-lg font-semibold uppercase sm:size-12"
          />
        </span>
      ))}
    </div>
  );
}

/** The join form used by the dialog and the empty state. POST /api/join, then open the room. */
export function JoinRoomForm({ onJoined, autoFocus = false }: { onJoined?: () => void; autoFocus?: boolean }) {
  const router = useRouter();
  const labelId = useId();
  const [code, setCode] = useState<string[]>(() => Array(LENGTH).fill(""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = code.every(Boolean);
  const wrap = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (autoFocus) wrap.current?.querySelector("input")?.focus();
  }, [autoFocus]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!full) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ code: code.join("") }),
      });
      const data = (await res.json().catch(() => ({}))) as { shipmentId?: string; error?: string };
      if (!res.ok || !data.shipmentId) {
        setError(data.error ?? "Could not join that room.");
        return;
      }
      onJoined?.();
      router.push(`/chat?shipment=${encodeURIComponent(data.shipmentId)}`);
      router.refresh();
    } catch {
      setError("Could not reach ShipIt. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={wrap} onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
      <p id={labelId} className="text-center font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#50676f]">
        Room code
      </p>
      <CodeInput value={code} onChange={setCode} labelId={labelId} />
      {error ? (
        <p role="alert" className="rounded-lg bg-[#fbe9e7] px-3 py-2 text-center text-sm text-[#9a2f2b]">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={!full || busy}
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
