"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useRoomEvents } from "./realtime";
import { cx, fmtDate } from "./ui";

type Item = { id: string; kind: string; title: string; body: string; href: string; read: boolean; createdAt: string };

/**
 * The bell: unread count, a panel with the latest notifications, live updates
 * over the caller's own "user:<id>" channel. Opening an item marks it read.
 */
export function NotificationBell({ userId }: { userId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [unread, setUnread] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/notifications", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { unread: number; items: Item[] };
    setItems(data.items);
    setUnread(data.unread);
  }, []);

  useEffect(() => {
    // First load after mount; state is only set inside the promise callbacks.
    let cancelled = false;
    fetch("/api/notifications", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ unread: number; items: Item[] }>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        setItems(data.items);
        setUnread(data.unread);
      })
      .catch((err: unknown) => console.warn("notifications load failed", err));
    return () => {
      cancelled = true;
    };
  }, []);
  useRoomEvents(`user:${userId}`, () => void load().catch(() => undefined));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markRead(body: { all: true } | { ids: string[] }) {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    await load();
  }

  async function openItem(n: Item) {
    setOpen(false);
    if (!n.read) await markRead({ ids: [n.id] });
    router.push(n.href);
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink-2 hover:bg-paper hover:text-brand"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" aria-hidden />
        {unread > 0 ? (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal px-1 text-[11px] font-semibold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="fixed inset-x-3 top-14 z-30 max-h-[70vh] overflow-y-auto rounded-2xl border border-rose bg-paper shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-96">
          <div className="flex items-center justify-between border-b border-rose/70 px-4 py-3">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-2">Notifications</p>
            {unread > 0 ? (
              <button type="button" onClick={() => void markRead({ all: true })} className="text-xs font-medium text-brand hover:underline">
                Mark all read
              </button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted">Nothing yet. Updates about your shipments appear here.</p>
          ) : (
            <ul className="divide-y divide-rose/60">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(n)}
                    className={cx("flex w-full gap-3 px-4 py-3 text-left hover:bg-cream/70", n.read ? "opacity-70" : "")}
                  >
                    <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-teal")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium text-ink">{n.title}</span>
                      <span className="mt-0.5 block break-words text-xs text-ink-2">{n.body}</span>
                      <span className="mt-1 block text-[11px] text-muted">{fmtDate(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
