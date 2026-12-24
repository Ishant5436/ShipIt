import { afterAll, beforeAll, expect, it } from "vitest";
import type { User } from "@/lib/types";

process.env.MONGODB_DB = "shipit_api_v1_test";
process.env.SHIPIT_DISPATCH = "off";

// Calls the real /api/v1/shipments route handlers with real API keys, the way an
// integration would over HTTP.
let db: typeof import("@/lib/db");
let online = false;
beforeAll(async () => {
  db = await import("@/lib/db");
  try {
    await db.getDb();
    online = true;
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "MongoServerSelectionError") throw err;
  }
}, 15_000);
afterAll(async () => {
  if (online) await (await db.getDb()).dropDatabase();
  await db.closeDb();
});

const URL = "http://localhost/api/v1/shipments";
const body = {
  title: "API import", origin: "Mundra", destination: "Rotterdam", mode: "sea", incoterm: "FOB",
  cargo: "Cotton yarn", etd: "2027-01-20T10:00:00.000Z", cutoff: "2027-01-18T10:00:00.000Z",
  invoiceValue: 12000, freightRate: null, currency: "usd",
};

async function keyFor(role: User["role"]) {
  const { hashToken } = await import("@/lib/access");
  const { randomBytes } = await import("node:crypto");
  const c = await db.cols();
  const user: User = { _id: db.newId(), role, name: role, org: role + " Co", email: `${role}-${db.newId()}@example.com`, createdAt: new Date() };
  await c.users.insertOne(user);
  const key = "shipit_" + randomBytes(32).toString("base64url");
  await c.apiKeys.insertOne({ _id: user._id, hash: hashToken(key), createdAt: new Date() });
  return { key, user };
}

const call = async (method: "GET" | "POST", key?: string, payload?: unknown, headers: Record<string, string> = {}) => {
  const route = await import("@/app/api/v1/shipments/route");
  const req = new Request(URL, {
    method,
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json", ...headers },
    body: payload === undefined ? undefined : typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  const res = await route[method](req);
  return { status: res.status, json: await res.json() };
};

it("lists and creates shipments with an API key", async ctx => {
  if (!online) ctx.skip();
  const { key } = await keyFor("exporter");

  expect(await call("GET", key)).toEqual({ status: 200, json: { shipments: [] } });

  const created = await call("POST", key, body);
  expect(created.status).toBe(201);
  expect(created.json).toEqual({ id: expect.any(String), code: expect.stringMatching(/^SHP-/) });

  const listed = await call("GET", key);
  expect(listed.json.shipments).toHaveLength(1);
  expect(listed.json.shipments[0]).toMatchObject({ id: created.json.id, origin: "Mundra", destination: "Rotterdam", mode: "sea", status: "active" });
});

it("replays a retried create with the same Idempotency-Key instead of duplicating it", async ctx => {
  if (!online) ctx.skip();
  const { key } = await keyFor("exporter");
  const first = await call("POST", key, body, { "Idempotency-Key": "order-42" });
  const retry = await call("POST", key, body, { "Idempotency-Key": "order-42" });
  expect(first.status).toBe(201);
  expect(retry.json.id).toBe(first.json.id);
  expect((await call("GET", key)).json.shipments).toHaveLength(1);
  expect((await call("POST", key, body, { "Idempotency-Key": "" })).status).toBe(400);
});

it("rejects missing, unknown and revoked keys, bad input and non-exporters", async ctx => {
  if (!online) ctx.skip();
  const { key, user } = await keyFor("exporter");
  expect((await call("GET")).status).toBe(401);
  expect((await call("GET", "shipit_" + "x".repeat(43))).status).toBe(401);

  const invalid = await call("POST", key, { ...body, mode: "rail", currency: "dollars" });
  expect(invalid.status).toBe(400);
  expect(invalid.json.fieldErrors).toMatchObject({ mode: expect.any(String), currency: expect.any(String) });
  expect((await call("POST", key, "{not json")).status).toBe(400);

  const partner = await keyFor("forwarder");
  expect((await call("GET", partner.key)).status).toBe(200);
  expect((await call("POST", partner.key, body)).status).toBe(403);

  await (await db.cols()).apiKeys.deleteOne({ _id: user._id });
  expect((await call("GET", key)).status).toBe(401);
});
