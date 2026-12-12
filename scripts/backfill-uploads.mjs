// Copies document files that were saved to this laptop's disk (./.data/uploads)
// into MongoDB GridFS, where the deployed app reads them.
//
//   node scripts/backfill-uploads.mjs --dry-run   # show what would be copied
//   node scripts/backfill-uploads.mjs             # copy it
//
// Only files that a document version in the database points at are copied, and
// a file already in GridFS is skipped, so it is safe to run more than once.
// Reads MONGODB_URI and MONGODB_DB from .env / .env.local and prints counts only.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { GridFSBucket, MongoClient } from "mongodb";

const dryRun = process.argv.includes("--dry-run");
const local = {};
for (const file of [".env", ".env.local"]) {
  if (existsSync(file)) Object.assign(local, parseEnv(readFileSync(file, "utf8")));
}
const uri = local.MONGODB_URI ?? process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set in .env or .env.local");
  process.exit(1);
}

const root = path.join(process.cwd(), ".data", "uploads");
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
const counts = { copied: 0, alreadyStored: 0, notOnThisDisk: 0 };
try {
  const db = client.db(local.MONGODB_DB ?? process.env.MONGODB_DB ?? "shipit");
  const bucket = new GridFSBucket(db, { bucketName: "uploads" });
  const versions = await db
    .collection("document_versions")
    .find({}, { projection: { storageKey: 1, mimeType: 1 } })
    .toArray();

  for (const v of versions) {
    const key = String(v.storageKey ?? "");
    if (!key || key.startsWith("..") || path.isAbsolute(key)) continue;
    if (await bucket.find({ filename: key }).limit(1).hasNext()) {
      counts.alreadyStored++;
      continue;
    }
    const file = path.join(root, key);
    if (!existsSync(file)) {
      counts.notOnThisDisk++;
      continue;
    }
    if (!dryRun) {
      await new Promise((resolve, reject) => {
        const up = bucket.openUploadStream(key, { metadata: { contentType: v.mimeType } });
        up.once("finish", resolve);
        up.once("error", reject);
        up.end(readFileSync(file));
      });
    }
    counts.copied++;
  }
  console.log(`${dryRun ? "[dry run] would copy" : "copied"}: ${counts.copied}`);
  console.log(`already in GridFS: ${counts.alreadyStored}`);
  console.log(`not on this laptop (re-upload these in the app): ${counts.notOnThisDisk}`);
} finally {
  await client.close();
}
