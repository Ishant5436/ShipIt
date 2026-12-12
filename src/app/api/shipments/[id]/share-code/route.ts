import { errorResponse, requireMember } from "@/lib/access";
import { formatCode, revokeShareCode, rotateShareCode } from "@/lib/room-codes";
import { assertSameOrigin } from "@/lib/security";

/** POST: exporter/admin issues a new share code (the previous one stops working). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await params;
    const ctx = await requireMember(id, ["exporter"]);
    const code = await rotateShareCode(ctx);
    return Response.json({ code: formatCode(code.code), expiresAt: code.expiresAt.toISOString() }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

/** DELETE: exporter/admin turns sharing off. Guests already in the room stay until removed. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await params;
    const ctx = await requireMember(id, ["exporter"]);
    await revokeShareCode(ctx);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
