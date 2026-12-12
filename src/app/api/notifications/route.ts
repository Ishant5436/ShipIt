import { errorResponse, requireUser } from "@/lib/access";
import { cols } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/notifications: the caller's latest 30 notifications and unread count.
 * A magic-link session only sees notifications for its own shipment.
 */
export async function GET() {
  try {
    const { user, session } = await requireUser();
    const c = await cols();
    const filter = { userId: user._id, ...(session.sid ? { shipmentId: session.sid } : {}) };
    const [items, unread] = await Promise.all([
      c.notifications.find(filter).sort({ createdAt: -1 }).limit(30).toArray(),
      c.notifications.countDocuments({ ...filter, readAt: null }),
    ]);
    return Response.json(
      {
        unread,
        items: items.map((n) => ({
          id: n._id,
          kind: n.kind,
          title: n.title,
          body: n.body,
          href: n.href,
          read: n.readAt !== null,
          createdAt: n.createdAt.toISOString(),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
