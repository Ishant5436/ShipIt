import { requireMember } from "@/lib/access";
import { assertSameOrigin } from "@/lib/security";
import { invitePartner } from "@/lib/ops";
import { InviteInput } from "@/app/shipments/new/schema";
import { routeError } from "@/app/api/auth/route-error";

/**
 * POST /api/shipments/[id]/invites { email, name, org, role } -> { url, expiresAt, partnerId }.
 * Exporter (or admin) only. The partner also receives the link by email (visible at /dev/outbox offline).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    assertSameOrigin(req);
    const ctx = await requireMember(id, ["exporter"]);
    const body = InviteInput.parse(await req.json());

    // The origin passed the same-origin check above, so it is the address the
    // exporter is really using; the link is built for the partner's device from it.
    const { partner, url, expiresAt, delivery } = await invitePartner(ctx, body, req.headers.get("origin"));
    return Response.json({ url, expiresAt, partnerId: partner._id, delivery });
  } catch (err) {
    return routeError(err);
  }
}
