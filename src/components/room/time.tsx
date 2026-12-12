"use client";

import { useEffect, useState } from "react";
import { fmtDate } from "@/components/ui";

/**
 * Time helpers for the room (imported by the room components).
 * `now` starts at the server's clock so the first client render matches the
 * server render, then follows the browser clock every few seconds.
 */
export function useNow(serverNow: string): number {
  const [now, setNow] = useState(() => Date.parse(serverNow));
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

/** "in 3 h", "2 d ago", "just now". */
export function relTime(iso: string | null | undefined, now: number): string {
  if (!iso) return "";
  const diff = Date.parse(iso) - now;
  const minutes = Math.round(Math.abs(diff) / 60_000);
  if (minutes < 1) return "just now";
  let text: string;
  if (minutes < 60) text = `${minutes} min`;
  else if (minutes < 48 * 60) text = `${Math.round(minutes / 60)} h`;
  else text = `${Math.round(minutes / 1440)} d`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}

/** A clock time in the viewer's own time zone. suppressHydrationWarning: the server renders in its zone. */
export function Time({ iso, withTime = true }: { iso: string | null | undefined; withTime?: boolean }) {
  if (!iso) return <span>-</span>;
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {fmtDate(iso, withTime)}
    </time>
  );
}
