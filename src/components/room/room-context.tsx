"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { RoomData } from "@/server/room";

/**
 * Shared state for the room components (provided by RoomClient).
 * `refresh` refetches GET /api/shipments/[id]; every mutation calls it when it finishes.
 */
export type RoomContextValue = { room: RoomData; now: number; refresh: () => Promise<void> };

const Ctx = createContext<RoomContextValue | null>(null);

export function RoomProvider({ value, children }: { value: RoomContextValue; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRoom(): RoomContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRoom must be used inside RoomProvider");
  return v;
}

/**
 * Runs one mutation at a time for a group of buttons: tracks which key is
 * pending, keeps the last error message, and refetches the room on success.
 */
export function useAction() {
  const { refresh } = useRoom();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (key: string, fn: () => Promise<unknown>): Promise<boolean> => {
      setPending(key);
      setError(null);
      try {
        await fn();
        await refresh();
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong");
        return false;
      } finally {
        setPending(null);
      }
    },
    [refresh],
  );

  return { pending, busy: pending !== null, error, run, clearError: () => setError(null) };
}

export function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-danger">
      {message}
    </p>
  );
}
