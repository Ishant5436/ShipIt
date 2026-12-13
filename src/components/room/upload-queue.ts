import type { DocType } from "@/lib/types";

/** The hosting platform rejects request bodies over 4.5 MB, so each file is sent on its own and capped at 4 MB. */
export const MAX_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 10;
export const ALLOWED_MIME = new Set(["application/pdf", "image/png", "image/jpeg"]);

export type QueueStatus = "ready" | "uploading" | "done" | "failed";

export type QueuedFile = {
  id: string;
  file: File;
  type: DocType;
  status: QueueStatus;
  progress: number;
  error: string | null;
};

/** Why a file cannot be uploaded, or null when it can. */
export function fileProblem(file: File): string | null {
  if (file.size === 0) return "The file is empty.";
  if (!ALLOWED_MIME.has(file.type)) return "Only PDF, PNG or JPEG files are accepted.";
  if (file.size > MAX_BYTES) return "Larger than 4 MB.";
  return null;
}

const fingerprint = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

/**
 * Adds newly picked files to the queue. Files already queued are ignored, the
 * queue never grows past MAX_FILES, and a file that fails fileProblem() is kept
 * as "failed" so the person sees why instead of it silently vanishing.
 */
export function addToQueue(
  queue: QueuedFile[],
  picked: File[],
  defaultType: DocType,
  makeId: () => string,
  allowedTypes: readonly DocType[] = [],
): { queue: QueuedFile[]; dropped: number } {
  const seen = new Set(queue.map((q) => fingerprint(q.file)));
  const next = [...queue];
  let dropped = 0;
  for (const file of picked) {
    if (seen.has(fingerprint(file))) continue;
    if (next.length >= MAX_FILES) {
      dropped++;
      continue;
    }
    seen.add(fingerprint(file));
    const problem = fileProblem(file);
    // In a batch, prefill only unambiguous names and only for types the caller can upload.
    const name = "_" + file.name.toLowerCase().replace(/[^a-z0-9]+/g, "_") + "_";
    const matches = picked.length > 1
      ? allowedTypes.filter(t => t !== "other" && name.includes("_" + t + "_"))
      : [];
    next.push({
      id: makeId(),
      file,
      type: matches.length === 1 ? matches[0] : defaultType,
      status: problem ? "failed" : "ready",
      progress: 0,
      error: problem,
    });
  }
  return { queue: next, dropped };
}

/** Files that will be sent: waiting ones, plus failed ones whose problem was the upload itself (a retry). */
export function sendable(queue: QueuedFile[]): QueuedFile[] {
  return queue.filter((q) => q.status === "ready" || (q.status === "failed" && fileProblem(q.file) === null));
}

/**
 * Document types that more than one sendable file is set to. Each type keeps a
 * version history, so the later file becomes the newer version of the same document.
 */
export function repeatedTypes(queue: QueuedFile[]): DocType[] {
  const counts = new Map<DocType, number>();
  for (const q of sendable(queue)) counts.set(q.type, (counts.get(q.type) ?? 0) + 1);
  return [...counts].filter(([, n]) => n > 1).map(([t]) => t);
}
