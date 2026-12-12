import { cols } from "@/lib/db";
import { HttpError, errorResponse, requireUser } from "@/lib/access";
import { requireChatAccess } from "@/lib/room-codes";
import { subscribe, type RoomEvent } from "@/lib/realtime";

export const dynamic = "force-dynamic";

/**
 * Local-mode realtime: Server-Sent Events fed by the in-process bus.
 * ?shipment=<id> streams one room (member or chat guest); ?shipment=* streams
 * hints for every shipment the user belongs to (the dashboard).
 */
export async function GET(req: Request) {
  const shipment = new URL(req.url).searchParams.get("shipment") ?? "";
  let allowed: ((e: RoomEvent) => boolean) | null = null;
  try {
    if (shipment === "*") {
      const { user } = await requireUser();
      const { members } = await cols();
      const ids = new Set(
        (await members.find({ userId: user._id }, { projection: { shipmentId: 1 } }).toArray()).map((m) => m.shipmentId),
      );
      allowed = (e) => user.role === "admin" || ids.has(e.shipmentId);
    } else if (shipment.startsWith("user:")) {
      // Notification hints: only the caller's own channel, never someone else's.
      const { user } = await requireUser();
      if (shipment !== `user:${user._id}`) throw new HttpError(403, "Not your notifications");
      allowed = () => true;
    } else {
      // Events are invalidation hints only (no data), so chat guests may listen too.
      await requireChatAccess(shipment);
      allowed = () => true;
    }
  } catch (err) {
    return errorResponse(err);
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => controller.enqueue(encoder.encode(chunk));
      send(": connected\n\n");
      const unsub = subscribe(shipment, (e) => {
        if (allowed?.(e)) send(`data: ${JSON.stringify(e)}\n\n`);
      });
      const ping = setInterval(() => send(": ping\n\n"), 25_000);
      cleanup = () => {
        clearInterval(ping);
        unsub();
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        controller.close();
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
