import { MongoClient, type Db, type Collection, type Document } from "mongodb";
import type { Provider, ServiceRequest } from "./services";
import { env } from "./env";
import type {
  AuthToken,
  Credential,
  Notification,
  RateLimit,
  RoomCode,
  RoomGuest,
  AuditEvent,
  DocumentRec,
  DocumentVersion,
  Issue,
  MagicLink,
  Message,
  Milestone,
  OutboxEmail,
  Quote,
  Shipment,
  ShipmentMember,
  Task,
  User,
} from "./types";

/**
 * One MongoClient per process. In dev, Next hot-reloads modules, so the client
 * is cached on globalThis to avoid opening a new pool on every edit.
 */
type Cache = { client: MongoClient | null; ready: Promise<Db> | null };
const g = globalThis as unknown as { __shipitMongo?: Cache };
const cache: Cache = g.__shipitMongo ?? { client: null, ready: null };
g.__shipitMongo = cache;

export function getDb(): Promise<Db> {
  if (!cache.ready) {
    // Each warm Vercel process owns a pool per server. Limit query sockets
    // even when many dashboard reads or index commands arrive together.
    const client = new MongoClient(env.mongoUri, {
      appName: "ShipIt",
      maxPoolSize: 5,
      minPoolSize: 0,
      maxIdleTimeMS: 30_000,
      waitQueueTimeoutMS: 10_000,
      serverSelectionTimeoutMS: 5_000,
    });
    cache.client = client;
    cache.ready = client
      .connect()
      .then(async (c) => {
        const db = c.db(env.mongoDb);
        await initializeIndexes(db);
        return db;
      })
      .catch(async (err: unknown) => {
        // A failed index command can leave a fully connected pool behind.
        await client.close().catch(() => undefined);
        if (cache.client === client) {
          cache.client = null;
          cache.ready = null;
        }
        throw err;
      });
  }
  return cache.ready;
}

export async function closeDb() {
  const client = cache.client;
  cache.client = null;
  cache.ready = null;
  await client?.close();
}

type Counter = { _id: string; seq: number; documentId?: string };

export async function cols() {
  const db = await getDb();
  const c = <T extends Document>(name: string) => db.collection<T>(name);
  return {
    webhooks: c<Pick<AuditEvent, "_id" | "shipmentId" | "action" | "at"> & {
      destination: string; attempts: number; nextAttempt: Date;
    }>("webhook_queue"),
    imports: c<{ _id: string; fingerprint: string; shipmentId: string; ready: boolean }>("shipment_imports"),
    apiKeys: c<{ _id: string; hash: string; createdAt: Date }>("api_keys"),
    providers: c<Provider>("providers"),
    requests: c<ServiceRequest>("service_requests"),
    users: c<User>("users"),
    shipments: c<Shipment>("shipments"),
    members: c<ShipmentMember>("shipment_members"),
    magicLinks: c<MagicLink>("magic_links"),
    documents: c<DocumentRec>("documents"),
    versions: c<DocumentVersion>("document_versions"),
    milestones: c<Milestone>("milestones"),
    tasks: c<Task>("tasks"),
    issues: c<Issue>("issues"),
    messages: c<Message>("messages"),
    audit: c<AuditEvent>("audit_events"),
    quotes: c<Quote>("quotes"),
    outbox: c<OutboxEmail>("outbox"),
    counters: c<Counter>("counters"),
    credentials: c<Credential>("credentials"),
    authTokens: c<AuthToken>("auth_tokens"),
    rateLimits: c<RateLimit>("rate_limits"),
    notifications: c<Notification>("notifications"),
    roomCodes: c<RoomCode>("room_codes"),
    guests: c<RoomGuest>("room_guests"),
  };
}
export type Cols = Awaited<ReturnType<typeof cols>>;

/**
 * One document record per shipment and type: concurrent first uploads of a type
 * can then never create two. Databases made before this index was unique have
 * the same keys without it; MongoDB keeps one index per key pattern, so that
 * one is replaced. If old duplicates block the unique index, the app keeps
 * running on the old index and logs why.
 */
export async function ensureUniqueDocumentIndex(db: Db) {
  const docs = db.collection("documents");
  const spec = { shipmentId: 1, type: 1 };
  try {
    await docs.createIndex(spec, { unique: true });
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code !== 85 && code !== 86) throw err; // 85/86: an index on these keys exists with other options
    const old = (await docs.indexes()).find((i) => i.key.shipmentId === 1 && i.key.type === 1 && Object.keys(i.key).length === 2);
    if (!old?.name) throw err;
    if (old.unique) return true;
    await docs.dropIndex(old.name);
    try {
      await docs.createIndex(spec, { unique: true });
    } catch (dupErr) {
      await docs.createIndex(spec);
      if ((dupErr as { code?: number }).code !== 11000) throw dupErr;
      console.error("documents: unique (shipmentId, type) index not created; duplicates exist", dupErr);
      return false;
    }
  }
  return true;
}

// Bump when changing the index definitions below. One small read replaces
// replaying all index commands on every serverless cold start.
const INDEX_VERSION = "indexes-v1";
type IndexSetup = { _id: string; owner: string; leaseUntil: Date; ready: boolean };

export async function initializeIndexes(db: Db) {
  const setup = db.collection<IndexSetup>("schema_migrations");
  const owner = newId();
  const key = { _id: INDEX_VERSION };
  let delay = 100;
  for (;;) {
    const current = await setup.findOne(key);
    if (current?.ready) return;
    if (current && current.leaseUntil.getTime() > Date.now()) {
      // Wait for the installer instead of issuing a second batch of commands.
      await new Promise(resolve => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 2_000);
      continue;
    }
    const claim = { ...key, owner, leaseUntil: new Date(Date.now() + 60_000), ready: false };
    if (current) {
      const result = await setup.replaceOne({ ...key, owner: current.owner, ready: false }, claim);
      if (!result.matchedCount) continue;
    } else {
      try {
        await setup.insertOne(claim);
      } catch (err) {
        if ((err as { code?: number }).code === 11000) continue;
        throw err;
      }
    }
    try {
      const complete = await ensureIndexes(db);
      // Keep legacy databases usable, but retry on a later start after duplicate cleanup.
      if (complete) await setup.updateOne({ ...key, owner }, { $set: { ready: true } });
      else await setup.deleteOne({ ...key, owner });
      return;
    } catch (err) {
      await setup.deleteOne({ ...key, owner, ready: false }).catch(() => undefined);
      throw err;
    }
  }
}

async function ensureIndexes(db: Db) {
  const idx = (name: string): Collection => db.collection(name);
  const [uniqueDocuments] = await Promise.all([
    ensureUniqueDocumentIndex(db),
    idx("webhook_queue").createIndex({ destination: 1, nextAttempt: 1 }),
    idx("api_keys").createIndex({ hash: 1 }, { unique: true }),
    idx("quotes").createIndex({ shipmentId: 1 }, { unique: true, partialFilterExpression: { status: "accepted" } }),
    idx("service_requests").createIndex({ requester: 1, createdAt: -1 }),
    idx("service_requests").createIndex({ "bids.providerId": 1, createdAt: -1 }),
    idx("users").createIndex({ email: 1 }, { unique: true }),
    idx("users").createIndex({ googleSub: 1 }, { unique: true, partialFilterExpression: { googleSub: { $type: "string" } } }),
    idx("shipments").createIndex({ code: 1 }, { unique: true }),
    idx("shipments").createIndex({ status: 1, "health.band": 1 }),
    idx("shipment_members").createIndex({ shipmentId: 1, userId: 1 }, { unique: true }),
    idx("shipment_members").createIndex({ userId: 1 }),
    idx("magic_links").createIndex({ tokenHash: 1 }, { unique: true }),
    idx("document_versions").createIndex({ shipmentId: 1, version: -1 }),
    idx("document_versions").createIndex({ documentId: 1, version: -1 }),
    idx("milestones").createIndex({ shipmentId: 1, order: 1 }, { unique: true }),
    idx("tasks").createIndex({ shipmentId: 1, status: 1, dueAt: 1 }),
    idx("issues").createIndex({ shipmentId: 1, status: 1 }),
    // Only new, keyed findings participate. Historical and resolved issues remain intact.
    idx("issues").createIndex({ shipmentId: 1, dedupeKey: 1 }, {
      unique: true, partialFilterExpression: { status: "open", dedupeKey: { $type: "string" } },
    }),
    idx("messages").createIndex({ shipmentId: 1, createdAt: 1 }),
    idx("audit_events").createIndex({ shipmentId: 1, at: -1 }),
    idx("outbox").createIndex({ createdAt: -1 }),
    // Auth: tokens and rate-limit windows delete themselves when they expire.
    idx("auth_tokens").createIndex({ tokenHash: 1 }, { unique: true }),
    idx("auth_tokens").createIndex({ userId: 1, purpose: 1 }),
    idx("auth_tokens").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    idx("rate_limits").createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
    idx("notifications").createIndex({ userId: 1, createdAt: -1 }),
    idx("notifications").createIndex({ userId: 1, readAt: 1 }),
    // Share codes and chat-only guests.
    idx("room_codes").createIndex({ code: 1 }, { unique: true }),
    idx("room_codes").createIndex({ shipmentId: 1, revokedAt: 1 }),
    idx("room_guests").createIndex({ shipmentId: 1, userId: 1 }, { unique: true }),
    idx("room_guests").createIndex({ userId: 1, removedAt: 1 }),
  ]);
  return uniqueDocuments;
}

export const newId = () => crypto.randomUUID();
