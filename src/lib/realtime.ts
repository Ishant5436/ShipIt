import { cols, newId } from "./db";
import { env, modes } from "./env";

/**
 * Realtime fan-out for shipment rooms (FR-11, NFR-02: updates within 2 s).
 *
 * Events are *invalidation hints* only ({ type, shipmentId, at }); they carry
 * no shipment data. A client that hears one refetches through the API, where
 * requireMember() and NFR-07 redaction apply. So a public broadcast channel
 * cannot leak anything even if someone else subscribes to the topic.
 *
 * Local mode: an in-process bus feeding a Server-Sent Events route.
 * Supabase mode: also POSTs to Supabase Realtime's broadcast REST endpoint,
 * which works from serverless functions with no open socket.
 */
export type RoomEvent = { type: string; shipmentId: string; at: string; ref?: string };
type Listener = (e: RoomEvent) => void;

const g = globalThis as unknown as { __shipitBus?: Map<string, Set<Listener>> };
const bus: Map<string, Set<Listener>> = g.__shipitBus ?? new Map();
g.__shipitBus = bus;

export const topicFor = (shipmentId: string) => `shipment:${shipmentId}`;

export function subscribe(shipmentId: string, fn: Listener): () => void {
  const set = bus.get(shipmentId) ?? new Set<Listener>();
  set.add(fn);
  bus.set(shipmentId, set);
  return () => {
    set.delete(fn);
    if (set.size === 0) bus.delete(shipmentId);
  };
}

export async function publish(shipmentId: string, type: string, ref?: string): Promise<void> {
  // Rotate only after a room write. Notification channels are per-user.
  if (shipmentId !== "*" && !shipmentId.startsWith("user:")) {
    try {
      const { shipments } = await cols();
      await shipments.updateOne({ _id: shipmentId }, { $set: { roomRevision: newId() } });
    } catch (error) {
      console.warn("Room revision unavailable", error);
    }
  }
  const event: RoomEvent = { type, shipmentId, at: new Date().toISOString(), ref };
  for (const fn of bus.get(shipmentId) ?? []) fn(event);
  // "*" listeners (the dashboard) hear every shipment.
  for (const fn of bus.get("*") ?? []) fn(event);

  if (modes.supabase) {
    const res = await fetch(`${env.supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      signal: AbortSignal.timeout(3000),
      headers: {
        "Content-Type": "application/json",
        apikey: env.supabaseServiceKey,
        Authorization: `Bearer ${env.supabaseServiceKey}`,
      },
      body: JSON.stringify({
        messages: [
          { topic: topicFor(shipmentId), event: "room", payload: event, private: false },
          { topic: "shipments", event: "room", payload: event, private: false },
        ],
      }),
    }).catch(() => null);
    if (!res?.ok) console.warn("Room broadcast unavailable", res?.status);
  }
}
