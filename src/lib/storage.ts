import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env, modes } from "./env";

/**
 * Document storage. Files are never public: the download route calls
 * requireMember() first, then streams the file (local) or redirects to a
 * short-lived signed URL (Supabase Storage).
 */
const LOCAL_ROOT = path.join(process.cwd(), ".data", "uploads");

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
  const full = path.join(LOCAL_ROOT, k);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
}

/** Local mode returns bytes; Supabase mode returns a 60 s signed URL. */
export async function getObject(key: string): Promise<{ bytes: Uint8Array } | { url: string }> {
  const k = safeKey(key);
  if (modes.supabase) {
    const { data, error } = await supabase().storage.from(env.supabaseBucket).createSignedUrl(k, 60);
    if (error || !data) throw new Error(`signed url failed: ${error?.message}`);
    return { url: data.signedUrl };
  }
  return { bytes: new Uint8Array(await readFile(path.join(LOCAL_ROOT, k))) };
}

/** Raw bytes for agents (the Auditor sends PDFs to the model). */
export async function readObjectBytes(key: string): Promise<Uint8Array> {
  const k = safeKey(key);
  if (modes.supabase) {
    const { data, error } = await supabase().storage.from(env.supabaseBucket).download(k);
    if (error || !data) throw new Error(`storage download failed: ${error?.message}`);
    return new Uint8Array(await data.arrayBuffer());
  }
  return new Uint8Array(await readFile(path.join(LOCAL_ROOT, k)));
}
