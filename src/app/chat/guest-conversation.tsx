"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, LoaderCircle, Plane, SendHorizontal, Ship, Truck } from "lucide-react";
import { GuestTools } from "./guest-tools";
import { useRoomEvents } from "@/components/realtime";
import { snapshotQuery } from "@/lib/polling";
import { apiGet, apiPost } from "@/components/room/api";
import { Time } from "@/components/room/time";
import { cx } from "@/components/ui";
import { ROLE_LABEL, type Role } from "@/lib/types";
import type { GuestChatData } from "@/server/guest-chat";

const TRANSPORT_ICON = { sea: Ship, air: Plane, road: Truck };
const roleLabel = (role: string | null) => (role === "guest" ? "Guest" : role && role in ROLE_LABEL ? ROLE_LABEL[role as Role] : null);

/**
 * Chat-only view of a shipment room for guests who joined with a share code.
 * Reads GET /api/shipments/[id]/chat (no documents, tasks or money values) and
 * refreshes on realtime hints, the same way the member room does.
 */
export function GuestConversation({ initial }: { initial: GuestChatData }) {
  const [data, setData] = useState(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const id = initial.shipment.id;

  const revision = useRef(initial.revision);
  const lastFull = useRef(Date.parse(initial.serverNow));
  const polling = useRef(false);
  const issued = useRef(0);
  const applied = useRef(0);
  const refresh = useCallback(async (poll = false) => {
    if (poll && polling.current) return;
    if (poll) polling.current = true;
    const mine = ++issued.current;
    try {
      const since = snapshotQuery(poll, revision.current, lastFull.current, Date.now());
      const next = await apiGet<GuestChatData | null>(`/api/shipments/${encodeURIComponent(id)}/chat${since}`);
      if (!next || mine <= applied.current) return;
      applied.current = mine;
      revision.current = next.revision;
      lastFull.current = Date.now();
      if (next.access === "member") {
        if (!text.trim()) window.location.reload();
        else setData(next);
        return;
      }
      setData(next);
    } catch (err) {
      if ((err as { status?: number }).status === 403) setRemoved(true);
    } finally {
      if (poll) polling.current = false;
    }
  }, [id, text]);

  useRoomEvents(id, event => void refresh(event.type === "refresh"));

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [data.messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      await apiPost(`/api/shipments/${encodeURIComponent(id)}/messages`, { body });
      setText("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the message");
    } finally {
      setSending(false);
    }
  }

  const s = data.shipment;
  const TransportIcon = TRANSPORT_ICON[s.mode];

  return (
    <section aria-labelledby="guest-title" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="shipit-chat-banner shrink-0">
        <div className="flex min-h-[4.85rem] items-center gap-3 px-4 py-3 sm:gap-4 sm:px-6">
          <div className="shipit-chat-avatar shipit-chat-banner-avatar" aria-hidden>
            <TransportIcon className="size-5" strokeWidth={1.75} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 id="guest-title" className="max-w-full truncate text-base leading-tight font-bold sm:text-lg">{s.title}</h1>
              <span className="rounded-full bg-[#f3ede1] px-2.5 py-1 text-[11px] font-semibold text-[#1f6773]">Guest · summaries</span>
            </div>
            <p className="shipit-chat-route mt-1 flex min-w-0 items-center gap-1.5 text-xs">
              <span className="truncate">{s.origin.replace(/\s*\([A-Z0-9]+\)$/, "")}</span>
              <ArrowRight aria-hidden className="size-3 shrink-0" />
              <span className="sr-only">to</span>
              <span className="truncate">{s.destination.replace(/\s*\([A-Z0-9]+\)$/, "")}</span>
            </p>
          </div>
          <p className="hidden shrink-0 font-mono text-[11px] font-semibold tracking-wide text-[#1f6773] sm:block">{s.code}</p>
        </div>
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(20rem,34%)]">
        {!removed && <GuestTools data={data} refresh={refresh} />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col shipit-chat-wallpaper">
          <ol ref={listRef} aria-label="Messages" aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-5 sm:px-6">
            {data.messages.length === 0 ? (
              <li className="m-auto text-sm text-[#50676f]">No messages yet. Say hello to the shipment team.</li>
            ) : (
              data.messages.map((m) => {
                const mine = m.type === "user" && m.authorId === data.me.id;
                if (m.type === "system") {
                  return (
                    <li key={m.id} className="shipit-chat-marker mx-auto w-fit max-w-full rounded-full px-3 py-1.5 text-center text-xs">
                      {m.body} · <Time iso={m.createdAt} />
                    </li>
                  );
                }
                const role = m.type === "agent" ? "Agent update" : roleLabel(m.role);
                return (
                  <li key={m.id} className={cx("flex min-w-0", mine && "justify-end")}>
                    <div className="shipit-chat-bubble min-w-0 max-w-[88%] px-3 py-2 sm:px-3.5" data-kind={m.type === "agent" ? "agent" : mine ? "outgoing" : "incoming"}>
                      {mine ? null : (
                        <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                          <span className="shipit-chat-sender font-bold">{m.name}</span>
                          {role ? <span className="shipit-chat-meta text-[11px]">{role}</span> : null}
                        </div>
                      )}
                      <p className={cx("text-sm leading-[1.45] break-words whitespace-pre-wrap", !mine && "mt-1")}>{m.body}</p>
                      <div className="shipit-chat-meta mt-1 text-right text-[11px] tabular-nums">
                        <Time iso={m.createdAt} />
                      </div>
                    </div>
                  </li>
                );
              })
            )}
          </ol>
          {removed ? (
            <p role="status" className="border-t border-[#e9dfcc] bg-white px-4 py-4 text-center text-sm text-[#9a2f2b]">
              You no longer have access to this room. Ask the exporter for a new code.
            </p>
          ) : (
            <form onSubmit={(e) => void send(e)} className="shrink-0 border-t border-[#e9dfcc] bg-white px-4 py-3 sm:px-6">
              <div className="flex items-end gap-2">
                <label htmlFor="guest-message" className="sr-only">Message</label>
                <textarea
                  id="guest-message"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  rows={1}
                  maxLength={4000}
                  placeholder="Message the team, or ask @gemini status"
                  className="min-h-11 flex-1 resize-none rounded-xl border border-[#e9dfcc] bg-white px-3 py-2.5 text-sm focus:border-[#287f8e] focus:outline-none focus:ring-2 focus:ring-[#287f8e]/20"
                />
                <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="shipit-chat-send grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-50">
                  {sending ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <SendHorizontal aria-hidden className="size-4" />}
                </button>
              </div>
              {error ? <p role="alert" className="mt-2 text-sm text-[#9a2f2b]">{error}</p> : null}
            </form>
          )}
        </div>

      </div>
    </section>
  );
}
