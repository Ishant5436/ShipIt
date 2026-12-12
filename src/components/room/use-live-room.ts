"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useRoomEvents } from "@/components/realtime";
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

  const refresh = useCallback(async () => {
    const mine = ++issued.current;
    try {
      const next = await apiGet<RoomData>(`/api/shipments/${shipmentId}`);
      if (mine > applied.current) {
        applied.current = mine;
        setRoom(next);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.push("/login");
      else console.warn("room refresh failed", err);
    }
  }, [shipmentId, router]);

  const onEvent = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void refresh();
    }, 150);
  }, [refresh]);
  useRoomEvents(shipmentId, onEvent);

  // Safety net: catch up after a dropped connection, a sleeping phone or a hidden tab.
  useEffect(() => {
    const catchUp = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);
    const poll = setInterval(catchUp, 20_000);
    return () => {
      document.removeEventListener("visibilitychange", catchUp);
      window.removeEventListener("online", catchUp);
      clearInterval(poll);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refresh]);

  return useMemo(() => ({ room, now, refresh }), [room, now, refresh]);
}
