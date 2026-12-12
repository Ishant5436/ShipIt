import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { postQuote } from "@/lib/ops";
import { parseBody } from "@/server/room";

const Body = z.object({
  provider: z.string().trim().min(2).max(80),
  amount: z.number().finite().positive().max(1e9),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code"),
  transitDays: z.number().int().min(1).max(120),
  validUntil: z.coerce.date(),
  note: z.string().trim().max(300).nullish(),
});

/** POST /api/shipments/[id]/quotes: the forwarder quotes freight while booking is open. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id, ["forwarder"]);
    const b = await parseBody(req, Body);
    const q = await postQuote(ctx, { ...b, note: b.note ? b.note : null });
    return Response.json({ id: q._id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
