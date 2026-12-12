import { cols } from "@/lib/db";
import { canSee, errorResponse, HttpError, requireMember } from "@/lib/access";
import { getObject, MissingObjectError, readObjectBytes } from "@/lib/storage";

export const dynamic = "force-dynamic";

const INLINE_MIME = new Set(["application/pdf", "image/png", "image/jpeg"]);

/** ASCII fallback plus an RFC 5987 name, so any file name is safe inside a header. */
function dispositionFor(fileName: string, inline: boolean): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_") || "file";
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Only embed bytes that match their recorded media type. */
function matchesPreviewType(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === "application/pdf") return Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-");
  if (mimeType === "image/png") {
    return bytes.length >= 8 && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  return mimeType === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
}

/** GET /api/shipments/[id]/versions/[vid]/download: serves a private file, or an inline preview from the app origin. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) {
  try {
    const { id, vid } = await params;
    const ctx = await requireMember(id);
    const { versions, documents } = await cols();
    const version = await versions.findOne({ _id: vid, shipmentId: id });
    if (!version) throw new HttpError(404, "Document version not found");
    // NFR-07: the commercial invoice file states the invoice value, so only
    // roles allowed to see that value may open the file itself.
    const doc = await documents.findOne({ _id: version.documentId, shipmentId: id }, { projection: { type: 1 } });
    if (!doc) throw new HttpError(404, "Document not found");
    if (doc.type === "commercial_invoice" && !canSee(ctx.role, "invoiceValue")) {
      throw new HttpError(403, "The commercial invoice is restricted for your role");
    }

    const preview = new URL(req.url).searchParams.get("preview") === "1";
    const inline = INLINE_MIME.has(version.mimeType);
    if (preview && !inline) throw new HttpError(415, "This file format does not support previews");

    let object: Awaited<ReturnType<typeof getObject>>;
    try {
      object = preview ? { bytes: await readObjectBytes(version.storageKey) } : await getObject(version.storageKey);
    } catch (err) {
      if (err instanceof MissingObjectError) {
        throw new HttpError(404, "This file is no longer stored. Upload the document again.");
      }
      throw err;
    }
    if ("url" in object) return Response.redirect(object.url, 302);
    if (preview && !matchesPreviewType(version.mimeType, object.bytes)) {
      throw new HttpError(415, "This file does not match its recorded format");
    }

    return new Response(new Uint8Array(object.bytes), {
      headers: {
        "Content-Type": inline ? version.mimeType : "application/octet-stream",
        "Content-Disposition": dispositionFor(version.fileName, inline),
        "Content-Length": String(object.bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
