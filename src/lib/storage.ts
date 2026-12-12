import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { GridFSBucket } from "mongodb";
import { getDb } from "./db";
import { env, modes } from "./env";

/**
 * Document storage. Files are never public: the download route calls
 * requireMember() first, then returns the bytes or redirects to a short-lived
 * signed URL (Supabase Storage).
 *
 * Without Supabase, files live in MongoDB GridFS (bucket "uploads", filename =
 * storage key). Vercel functions cannot write to disk, and local dev and
 * production share one database, so a file must live where both can read it.
 * Files uploaded before GridFS sit in ./.data/uploads; reads fall back to them.
 */
const LOCAL_ROOT = path.join(process.cwd(), ".data", "uploads");
const BUCKET = "uploads";

/** The stored file is gone (for example uploaded to a laptop's disk before GridFS). */
export class MissingObjectError extends Error {
  constructor(key: string) {
    super(`stored file not found: ${key}`);
  }
}

async function bucket(): Promise<GridFSBucket> {
  return new GridFSBucket(await getDb(), { bucketName: BUCKET });
}

async function gridFsBytes(key: string): Promise<Uint8Array | null> {
  const b = await bucket();
  const [file] = await b.find({ filename: key }).sort({ uploadDate: -1 }).limit(1).toArray();
  if (!file) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of b.openDownloadStream(file._id)) chunks.push(chunk as Buffer);
  return new Uint8Array(Buffer.concat(chunks));
}

async function localBytes(key: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path.join(LOCAL_ROOT, key)));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT" || (err as NodeJS.ErrnoException).code === "ENOTDIR") {
      throw new MissingObjectError(key);
    }
    throw err;
  }
}

async function storedBytes(key: string): Promise<Uint8Array> {
  return (await gridFsBytes(key)) ?? (await localBytes(key));
}

const supabase = () =>
  createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });

/** Keys are generated server-side; this guards against path traversal anyway. */
function safeKey(key: string): string {
  const norm = path.posix.normalize(key).replace(/^\/+/, "");
  if (norm.startsWith("..") || norm.includes("\0")) throw new Error("bad storage key");
  return norm;
}

export function storageKeyFor(shipmentId: string, versionId: string, fileName: string): string {
  const clean = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
  return `${shipmentId}/${versionId}-${clean}`;
}

export async function putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const k = safeKey(key);
  if (modes.supabase) {
    const { error } = await supabase()
      .storage.from(env.supabaseBucket)
      .upload(k, bytes, { contentType: mimeType, upsert: false });
    if (error) throw new Error(`storage upload failed: ${error.message}`);
    return;
  }
  const upload = (await bucket()).openUploadStream(k, { metadata: { contentType: mimeType } });
  await new Promise<void>((resolve, reject) => {
    upload.once("finish", () => resolve());
    upload.once("error", reject);
    upload.end(Buffer.from(bytes));
  });
}

/** GridFS returns bytes; Supabase mode returns a 60 s signed URL. */
export async function getObject(key: string): Promise<{ bytes: Uint8Array } | { url: string }> {
  const k = safeKey(key);
  if (modes.supabase) {
    const { data, error } = await supabase().storage.from(env.supabaseBucket).createSignedUrl(k, 60);
    if (error || !data) throw new Error(`signed url failed: ${error?.message}`);
    return { url: data.signedUrl };
  }
  return { bytes: await storedBytes(k) };
}

/** Raw bytes for agents (the Auditor sends PDFs to the model). */
export async function readObjectBytes(key: string): Promise<Uint8Array> {
  const k = safeKey(key);
  if (modes.supabase) {
    const { data, error } = await supabase().storage.from(env.supabaseBucket).download(k);
    if (error || !data) throw new Error(`storage download failed: ${error?.message}`);
    return new Uint8Array(await data.arrayBuffer());
  }
  return storedBytes(k);
}
