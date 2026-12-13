"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, LoaderCircle, RefreshCw, X } from "lucide-react";
import { Button, Card, CardTitle } from "@/components/ui";
import { apiDelete, apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time } from "./time";

/**
 * Exporter/admin only: the room's chat share code. Anyone signed in who enters
 * it joins the chat as a guest (chat only). Shows who joined, with remove.
 */
export function ShareRoom() {
  const { room } = useRoom();
  const action = useAction();
  const [copied, setCopied] = useState(false);
  const sharing = room.sharing;
  if (!sharing) return null;
  const base = `/api/shipments/${encodeURIComponent(room.shipment.id)}`;

  const copy = async () => {
    if (!sharing.code) return;
    try {
      await navigator.clipboard.writeText(sharing.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card className="p-4">
      <CardTitle aside={<KeyRound className="size-4 text-[#1f6773]" aria-hidden />}>Share this room</CardTitle>
      {sharing.code ? (
        <>
          <div className="rounded-2xl border border-[#d9ccb3] bg-[#f3ede1] px-4 py-3">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#1f6773]">Room code</p>
            <p className="mt-1 font-[family-name:var(--landing-mono)] text-3xl font-medium tracking-[0.14em] text-[#102f3d]" aria-label={`Room code ${sharing.code.split("").join(" ")}`}>
              {sharing.code}
            </p>
            <p className="mt-1 text-xs text-[#50676f]">
              Expires <Time iso={sharing.expiresAt} /> · {sharing.guests.length} {sharing.guests.length === 1 ? "guest" : "guests"} in the room
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => void copy()}>
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
              {copied ? "Copied" : "Copy code"}
            </Button>
            <Button type="button" variant="secondary" disabled={action.busy} onClick={() => void action.run("rotate", () => apiPost(`${base}/share-code`))}>
              {action.pending === "rotate" ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
              New code
            </Button>
            <Button type="button" variant="ghost" disabled={action.busy} onClick={() => void action.run("revoke", () => apiDelete(`${base}/share-code`))}>
              Turn off
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-ink-2">
            Create a code anyone with a ShipIt account can use to join this chat as a guest. Guests can chat and see document statuses and issue counts. Files and field values stay private.
          </p>
          <Button type="button" className="mt-3 shipit-chat-send" disabled={action.busy} onClick={() => void action.run("rotate", () => apiPost(`${base}/share-code`))}>
            {action.pending === "rotate" ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />}
            Create room code
          </Button>
        </>
      )}
      <ErrorLine message={action.error} />

      {sharing.guests.length > 0 ? (
        <div className="mt-4 border-t border-rose/60 pt-3">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Guests</p>
          <ul className="mt-2 divide-y divide-rose/60">
            {sharing.guests.map((g) => (
              <li key={g.id} className="flex min-w-0 items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{g.name}</p>
                  <p className="truncate text-xs text-muted">{g.email}</p>
                </div>
                <span className="shrink-0 rounded-full bg-[#f3ede1] px-2 py-0.5 text-[11px] font-semibold text-[#1f6773]">{g.accessRequested ? "Access requested" : "Guest"}</span>
                <button
                  type="button"
                  aria-label={`Remove ${g.name} from the chat`}
                  disabled={action.busy}
                  onClick={() => void action.run(`remove:${g.id}`, () => apiDelete(`${base}/guests/${encodeURIComponent(g.id)}`))}
                  className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-[#fbe9e7] hover:text-[#9a2f2b]"
                >
                  {action.pending === `remove:${g.id}` ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <X className="size-4" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
