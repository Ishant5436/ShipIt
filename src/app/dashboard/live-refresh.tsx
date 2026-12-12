"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useRoomEvents } from "@/components/realtime";

/**
 * Listens to realtime hints for every shipment the user belongs to and asks
 * the server to re-render the dashboard. Bursts of events are folded into one
 * refresh by a 300 ms debounce. Renders nothing.
 */
export function LiveRefresh() {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useRoomEvents("*", () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      router.refresh();
    }, 300);
  });

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return null;
}
