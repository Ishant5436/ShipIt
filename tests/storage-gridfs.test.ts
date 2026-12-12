import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** In-memory stand-in for GridFS: just enough of GridFSBucket for storage.ts. */
type StoredFile = { _id: number; filename: string; uploadDate: Date; bytes: Buffer; contentType?: string };
const files: StoredFile[] = [];

vi.mock("mongodb", () => ({
  GridFSBucket: class {
    find(filter: { filename: string }) {
      const hits = files.filter((f) => f.filename === filter.filename);
      const chain = {
        sort: () => chain,
        limit: () => chain,
        toArray: async () => [...hits].sort((a, b) => b.uploadDate.getTime() - a.uploadDate.getTime()),
      };
      return chain;
    }
    openUploadStream(filename: string, opts: { metadata?: { contentType?: string } }) {
      const parts: Buffer[] = [];
      return new Writable({
        write(chunk, _enc, done) {
          parts.push(Buffer.from(chunk));
          done();
        },
        final(done) {
          files.push({
            _id: files.length + 1,
            filename,
            uploadDate: new Date(Date.now() + files.length),
            bytes: Buffer.concat(parts),
            contentType: opts.metadata?.contentType,
          });
          done();
        },
      });
    }
    async *openDownloadStream(id: number) {
      yield files.find((f) => f._id === id)!.bytes;
    }
  },
}));
vi.mock("@/lib/db", () => ({ getDb: async () => ({}) }));
vi.mock("@/lib/env", () => ({ modes: { supabase: false }, env: {} }));

let tmp: string;
let cwd: () => string;

beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "shipit-storage-"));
  cwd = process.cwd;
  process.cwd = () => tmp;
});

afterAll(async () => {
  process.cwd = cwd;
  await rm(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  files.length = 0;
  vi.resetModules();
});

describe("storage without Supabase", () => {
  it("stores uploads in GridFS and reads them back, without touching the disk", async () => {
    const { putObject, getObject, readObjectBytes } = await import("@/lib/storage");
    const bytes = new Uint8Array([37, 80, 68, 70, 45]);

    await putObject("s1/v1-invoice.pdf", bytes, "application/pdf");

    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ filename: "s1/v1-invoice.pdf", contentType: "application/pdf" });
    expect(await readObjectBytes("s1/v1-invoice.pdf")).toEqual(bytes);
    expect(await getObject("s1/v1-invoice.pdf")).toEqual({ bytes });
  });

  it("falls back to files uploaded to local disk before GridFS", async () => {
    const dir = path.join(tmp, ".data", "uploads", "s2");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "v1-old.pdf"), Buffer.from([1, 2, 3]));
    const { readObjectBytes } = await import("@/lib/storage");

    expect(await readObjectBytes("s2/v1-old.pdf")).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("reports a file stored nowhere as MissingObjectError", async () => {
    const { readObjectBytes, MissingObjectError } = await import("@/lib/storage");

    await expect(readObjectBytes("s3/v1-gone.pdf")).rejects.toBeInstanceOf(MissingObjectError);
  });

  it("still refuses keys that escape the uploads folder", async () => {
    const { readObjectBytes } = await import("@/lib/storage");

    await expect(readObjectBytes("../../etc/passwd")).rejects.toThrow("bad storage key");
  });
});
