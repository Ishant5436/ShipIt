import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoClient } from "mongodb";
import type { Db } from "mongodb";

const testName = "shipit_pool_test_" + crypto.randomUUID();
process.env.MONGODB_DB = testName;
let store: typeof import("@/lib/db");
let online = false;
const client = new MongoClient(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017", {
  monitorCommands: true, serverSelectionTimeoutMS: 2_000, maxPoolSize: 5,
});
const db = client.db(testName);
let creates = 0;
client.on("commandStarted", e => { if (e.commandName === "createIndexes") creates++; });

beforeAll(async () => {
  store = await import("@/lib/db");
  try {
    await client.connect();
    online = true;
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "MongoServerSelectionError") throw err;
  }
});

afterAll(async () => {
  await store.closeDb();
  if (online) await db.dropDatabase();
  await client.close();
});

it("coordinates concurrent startup, skips installed indexes and recovers abandoned setup", async ctx => {
  if (!online) ctx.skip();
  await Promise.all(Array.from({ length: 6 }, () => store.initializeIndexes(db)));
  const initial = creates;
  expect(initial).toBeGreaterThan(0);
  expect(await db.collection("documents").indexes()).toContainEqual(
    expect.objectContaining({ key: { shipmentId: 1, type: 1 }, unique: true }),
  );
  await store.initializeIndexes(db);
  expect(creates).toBe(initial);
  await db.collection("schema_migrations").updateOne({}, { $set: { ready: false, leaseUntil: new Date(0) } });
  await store.initializeIndexes(db);
  expect(creates).toBe(initial * 2);
}, 15_000);

it("closes a failed client and shares a bounded pool across retries", async ctx => {
  if (!online) ctx.skip();
  const close = vi.spyOn(MongoClient.prototype, "close");
  const connect = vi.spyOn(MongoClient.prototype, "connect");
  const select = vi.spyOn(MongoClient.prototype, "db").mockReturnValueOnce({
    collection: () => ({ findOne: async () => { throw new Error("temporary failure"); } }),
  } as unknown as Db);
  try {
    await expect(store.getDb()).rejects.toThrow("temporary failure");
    expect(close).toHaveBeenCalledOnce();
    const ready = store.getDb();
    expect(store.getDb()).toBe(ready);
    const connected = await ready;
    expect(connected.client.options).toMatchObject({ maxPoolSize: 5, minPoolSize: 0, maxIdleTimeMS: 30_000 });
    expect(connect).toHaveBeenCalledTimes(2);
  } finally {
    close.mockRestore();
    connect.mockRestore();
    select.mockRestore();
  }
});
