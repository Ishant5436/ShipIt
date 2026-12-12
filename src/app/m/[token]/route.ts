import { redirect } from "next/navigation";
import { HttpError, resolveMagicLink } from "@/lib/access";
import { startScopedSession } from "@/lib/auth";

/**
 * Magic-link entry (FR-04). A valid token starts a session pinned to the one
 * shipment the link was issued for and sends the partner to its room.
 * Unknown tokens and expired links go to /m/invalid?reason=invalid|expired.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let target: string;
  try {
    const link = await resolveMagicLink(token);
    await startScopedSession(link.userId, link.shipmentId, link.expiresAt);
    target = `/s/${link.shipmentId}`;
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    target = `/m/invalid?reason=${err.status === 410 ? "expired" : "invalid"}`;
  }
  // redirect() throws, so it stays outside the try block.
  redirect(target);
}
