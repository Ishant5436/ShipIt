import { errorResponse, HttpError, requireMember } from "@/lib/access";
import { uploadDocument } from "@/lib/ops";
import { DocType } from "@/lib/types";

// Vercel rejects request bodies over 4.5 MB before the function runs.
const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME = new Set(["application/pdf", "image/png", "image/jpeg"]);

/** Keeps printable characters only and caps the length; the storage layer sanitises again. */
function cleanFileName(name: string): string {
  const printable = [...name].filter((ch) => ch.charCodeAt(0) >= 32).join("");
  const base = printable.split(/[\\/]/).pop()?.trim() ?? "";
  return (base || "upload").slice(-120);
}

/** POST /api/shipments/[id]/documents (multipart: type, file): upload a new version of a document. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id);

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new HttpError(400, "Send the file as multipart form data");
    }
    const type = DocType.safeParse(form.get("type"));
    if (!type.success) throw new HttpError(400, "Choose a valid document type");
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Attach a file");
    if (file.size === 0) throw new HttpError(400, "The file is empty");
    if (file.size > MAX_BYTES) throw new HttpError(400, "The file is larger than 4 MB");
    if (!ALLOWED_MIME.has(file.type)) throw new HttpError(400, "Only PDF, PNG or JPEG files are accepted");

    const bytes = new Uint8Array(await file.arrayBuffer());
    const { document, version } = await uploadDocument(ctx, {
      type: type.data,
      fileName: cleanFileName(file.name),
      mimeType: file.type,
      bytes,
    });
    return Response.json({ documentId: document._id, versionId: version._id, version: version.version }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
