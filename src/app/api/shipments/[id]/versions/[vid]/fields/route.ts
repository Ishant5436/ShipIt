import { z } from "zod";
import { errorResponse, requireMember } from "@/lib/access";
import { reviewExtraction } from "@/lib/ops";
import { parseBody } from "@/server/room";

const num = z.number().finite().nonnegative().max(1e12).nullable().optional();
const text = z.string().trim().max(200).nullable().optional();

const Body = z
  .object({
    consignee: text,
    hs_code: z.string().trim().regex(/^[0-9. ]{0,14}$/, "HS code must be digits").nullable().optional(),
    gross_weight_kg: num,
    net_weight_kg: num,
    package_count: z.number().int().nonnegative().max(1e7).nullable().optional(),
    incoterm: text,
    invoice_value: num,
  })
  .strict();

/**
 * POST /api/shipments/[id]/versions/[vid]/fields: the exporter confirms or
 * corrects a document's fields (AG-06 human review). The Auditor then compares
 * the invoice and packing list again and closes mismatches that are fixed.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) {
  try {
    const { id, vid } = await params;
    const ctx = await requireMember(id, ["exporter"]);
    const fields = await parseBody(req, Body);
    await reviewExtraction(ctx, vid, fields);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
