"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";

export type RoomEvent = { type: string; shipmentId: string; at: string; ref?: string };

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * Subscribes to invalidation hints for one shipment ("*" = every shipment the
 * user belongs to, for the dashboard). Events carry no data: the handler
 * should refetch through the API, which enforces access and redaction.
 *
 * With Supabase configured it listens on a Broadcast channel; otherwise it
 * uses the local Server-Sent Events route /api/events.
 */
export function useRoomEvents(shipmentId: string, onEvent: (e: RoomEvent) => void) {
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (SUPABASE_URL && SUPABASE_ANON) {
      const sb = createClient(SUPABASE_URL, SUPABASE_ANON);
      const topic = shipmentId === "*" ? "shipments" : `shipment:${shipmentId}`;
      const channel = sb
        .channel(topic)
        .on("broadcast", { event: "room" }, ({ payload }) => handler.current(payload as RoomEvent))
        .subscribe();
      return () => {
        void sb.removeChannel(channel);
      };
    }
    // Serverless instances do not share the in-process event bus.
    if (process.env.NODE_ENV === "production") {
      const catchUp = () => {
        if (document.visibilityState === "visible") {
          handler.current({ type: "refresh", shipmentId, at: new Date().toISOString() });
        }
      };
      const interval = setInterval(catchUp, shipmentId === "*" || shipmentId.startsWith("user:") ? 15000 : 5000);
      document.addEventListener("visibilitychange", catchUp);
      window.addEventListener("online", catchUp);
      return () => {
        clearInterval(interval);
        document.removeEventListener("visibilitychange", catchUp);
        window.removeEventListener("online", catchUp);
      };
    }
    const es = new EventSource(`/api/events?shipment=${encodeURIComponent(shipmentId)}`);
    es.onmessage = (m) => {
      try {
        handler.current(JSON.parse(m.data) as RoomEvent);
      } catch (err) {
        console.warn("bad realtime frame", err);
      }
    };
    return () => es.close();
  }, [shipmentId]);
}
