import { describe, expect, it, vi } from "vitest";
import type { Db } from "mongodb";

vi.mock("@/lib/env", () => ({ env: { mongoUri: "", mongoDb: "" } }));
const { ensureUniqueDocumentIndex } = await import("@/lib/db");

/** A stand-in documents collection whose first createIndex fails as MongoDB does when an index on the keys exists. */
function fakeDb(opts: { conflict?: boolean; duplicates?: boolean; oldUnique?: boolean }) {
  let calls = 0;
  const docs = {
    createIndex: vi.fn(async (_spec: unknown, o?: { unique?: boolean }) => {
      calls += 1;
      if (calls === 1 && opts.conflict) throw Object.assign(new Error("IndexKeySpecsConflict"), { code: 86 });
      if (o?.unique && opts.duplicates) throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      return "shipmentId_1_type_1";
    }),
    indexes: vi.fn(async () => [{ name: "shipmentId_1_type_1", key: { shipmentId: 1, type: 1 }, unique: opts.oldUnique }]),
    dropIndex: vi.fn(async () => ({})),
  };
  return { db: { collection: () => docs } as unknown as Db, docs };
}

describe("unique (shipmentId, type) index on documents", () => {
  it("is created directly on a new database", async () => {
    const { db, docs } = fakeDb({});
    await ensureUniqueDocumentIndex(db);
    expect(docs.createIndex).toHaveBeenCalledExactlyOnceWith({ shipmentId: 1, type: 1 }, { unique: true });
    expect(docs.dropIndex).not.toHaveBeenCalled();
  });

  it("replaces the old non-unique index", async () => {
    const { db, docs } = fakeDb({ conflict: true });
    await ensureUniqueDocumentIndex(db);
    expect(docs.dropIndex).toHaveBeenCalledWith("shipmentId_1_type_1");
    expect(docs.createIndex).toHaveBeenLastCalledWith({ shipmentId: 1, type: 1 }, { unique: true });
  });

  it("keeps the app running on a plain index when old duplicates block it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, docs } = fakeDb({ conflict: true, duplicates: true });
    await expect(ensureUniqueDocumentIndex(db)).resolves.toBeUndefined();
    expect(docs.createIndex).toHaveBeenLastCalledWith({ shipmentId: 1, type: 1 });
    expect(log).toHaveBeenCalledOnce();
  });
});
