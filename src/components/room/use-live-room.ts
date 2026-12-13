"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useRoomEvents } from "@/components/realtime";
import { snapshotQuery } from "@/lib/polling";
import type { RoomData } from "@/server/room";
import { ApiError, apiGet } from "./api";
import { useNow } from "./time";

/** Share the authorized room snapshot and updates across the room and chat workspace. */
export function useLiveRoom(initial: RoomData) {
  const shipmentId = initial.shipment.id;
  const [room, setRoom] = useState<RoomData>(initial);
  const now = useNow(initial.serverNow);
  const router = useRouter();

  // Responses can arrive out of order: only apply one newer than what is on screen.
  const issued = useRef(0);
  const applied = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lastFull = useRef(Date.parse(initial.serverNow));
  const revision = useRef(initial.revision);
  const polling = useRef(false);

  const refresh = useCallback(async (poll = false) => {
    if (poll && polling.current) return;
    if (poll) polling.current = true;
    const mine = ++issued.current;
    try {
      // Fetch a complete snapshot periodically for time-based controls and missed events.
      const since = snapshotQuery(poll, revision.current, lastFull.current, Date.now());
      const next = await apiGet<RoomData | null>(`/api/shipments/${shipmentId}${since}`);
      if (!next) return; // Unchanged (204). Keep memoized documents and comparisons.
      if (mine > applied.current) {
        applied.current = mine;
        revision.current = next.revision;
        lastFull.current = Date.now();
        setRoom(next);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.push("/login");
      else if (err instanceof ApiError && [403, 404].includes(err.status)) router.replace("/dashboard");
      else console.warn("room refresh failed", err);
    } finally {
      if (poll) polling.current = false;
    }
  }, [shipmentId, router]);

  const onEvent = useCallback((event: { type: string }) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void refresh(event.type === "refresh");
    }, 150);
  }, [refresh]);
  useRoomEvents(shipmentId, onEvent);

  // Safety net: catch up after a dropped connection, a sleeping phone or a hidden tab.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && !(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) {
      return () => { if (timer.current) clearTimeout(timer.current); };
    }
    const catchUp = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, 20_000);
    return () => {
      document.removeEventListener("visibilitychange", catchUp);
      window.removeEventListener("online", catchUp);
      clearInterval(poll);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refresh]);

  return useMemo(() => ({ room, now, refresh }), [room, now, refresh]);
}
