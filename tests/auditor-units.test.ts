import { beforeEach, describe, expect, it, vi } from "vitest";
import { toKilograms } from "@/agents/rules";
import type { DocumentRec, DocumentVersion } from "@/lib/types";

/**
 * The model reports weights as printed plus their unit; the auditor stores
 * kilograms. These run extract_fields with a stand-in model reply.
 */
const h = vi.hoisted(() => ({
  reply: null as unknown,
  /** Per call to the model: "ok", "fail-after" (reads, then the reply fails) or "fail" (fails before reading). */
  script: [] as Array<"ok" | "fail-after" | "fail">,
  loopCalls: 0,
  saveExtraction: vi.fn(),
  reportAgentError: vi.fn(),
  postMessage: vi.fn(),
  createTask: vi.fn(),
  tasksClosed: vi.fn(),
  /** Versions and documents the stand-in database serves, for recoverStaleReads. */
  stale: [] as Array<Record<string, unknown>>,
  updateOne: vi.fn<(filter: unknown, update: unknown) => Promise<{ modifiedCount: number }>>(async () => ({ modifiedCount: 1 })),
}));

vi.mock("@/lib/env", () => ({ modes: { ai: true }, env: {} }));
vi.mock("@/lib/storage", () => ({ readObjectBytes: async () => new Uint8Array([37, 80, 68, 70]) }));
vi.mock("@/lib/audit", () => ({ agentActor: () => ({ type: "agent", id: "auditor", name: "Document Auditor" }) }));
vi.mock("@/lib/db", () => ({
  cols: async () => ({
    tasks: { findOne: async () => null, updateMany: h.tasksClosed },
    versions: {
      find: () => ({ toArray: async () => h.stale }),
      findOne: async (q: { _id: string }) => h.stale.find((v) => v._id === q._id) ?? null,
      updateOne: h.updateOne,
    },
    documents: {
      findOne: async () => ({ _id: "d1", type: "commercial_invoice", name: "invoice.pdf", currentVersion: 1 }),
      find: () => ({ toArray: async () => [] }), // nothing to compare against
    },
  }),
}));
vi.mock("@/lib/ops", () => ({
  saveExtraction: h.saveExtraction,
  createTask: h.createTask,
  flagIssue: vi.fn(),
  postMessage: h.postMessage,
  resolveIssueByAgent: vi.fn(),
}));
vi.mock("@/agents/ai", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/agents/ai")>();
  return {
    ...real,
    reportAgentError: h.reportAgentError,
    // Stands in for Gemini/Claude: calls record_fields once with the prepared reply.
    runToolLoop: async (opts: { handlers: Record<string, (input: unknown) => Promise<string>> }) => {
      const step = h.script[h.loopCalls++] ?? "ok";
      if (step === "fail") throw new Error("Gemini did not complete its response (MALFORMED_FUNCTION_CALL)");
      await opts.handlers.record_fields(h.reply);
      if (step === "fail-after") throw new Error("Gemini did not complete its response (no content)");
      return {};
    },
  };
});

const { extractFields, recoverStaleReads } = await import("@/agents/auditor");

const version = { _id: "v1", version: 1, mimeType: "application/pdf", size: 2500, storageKey: "k", fileName: "invoice.pdf" } as unknown as DocumentVersion;
const doc = { _id: "d1", type: "commercial_invoice" } as unknown as DocumentRec;
const sure = { consignee: 1, hs_code: 1, gross_weight_kg: 1, net_weight_kg: 1, package_count: 1, incoterm: 1, invoice_value: 1 };

function reply(gross: number | null, net: number | null, units?: Record<string, string | null>) {
  return {
    fields: {
      consignee: "Van Dijk Industrial Supply B.V.",
      hs_code: "7326.90.99",
      gross_weight_kg: gross,
      net_weight_kg: net,
      package_count: 120,
      incoterm: "FOB Nhava Sheva",
      invoice_value: 48000,
    },
    confidence: sure,
    ...(units ? { units } : {}),
  };
}

async function stored() {
  await extractFields("s1", version, doc);
  expect(h.reportAgentError).not.toHaveBeenCalled();
  const [, , , fields, , status] = h.saveExtraction.mock.calls.at(-1)!;
  return { fields, status };
}

beforeEach(() => {
  h.script = [];
  h.loopCalls = 0;
  h.saveExtraction.mockReset();
  h.reportAgentError.mockReset();
  h.postMessage.mockReset();
  h.createTask.mockReset();
  h.tasksClosed.mockReset();
  h.updateOne.mockClear();
  h.stale = [];
});

describe("toKilograms", () => {
  it("converts pounds exactly and rounds to 2 decimals", () => {
    expect(toKilograms(7672.08, "lb")).toBe(3480);
    expect(toKilograms(6878.43, "lb")).toBe(3120);
    // The demo invoice prints 6,878.41 lb (rounded conversion): within the 0.5 kg tolerance.
    expect(toKilograms(6878.41, "lb")).toBe(3119.99);
    expect(toKilograms(1, "lb")).toBe(0.45);
  });

  it("converts metric tonnes and leaves kilograms alone", () => {
    expect(toKilograms(3.48, "t")).toBe(3480);
    expect(toKilograms(3480, "kg")).toBe(3480);
  });

  it("treats a missing unit as kilograms and keeps nulls", () => {
    expect(toKilograms(3480, null)).toBe(3480);
    expect(toKilograms(3480, undefined)).toBe(3480);
    expect(toKilograms(null, "lb")).toBeNull();
    expect(toKilograms(Number.NaN, "kg")).toBeNull();
  });
});

describe("extract_fields stores weights in kilograms", () => {
  it("invoice printed in pounds is saved as 3,480 / 3,120 kg", async () => {
    h.reply = reply(7672.08, 6878.43, { gross_weight_kg: "lb", net_weight_kg: "lb" });
    const { fields, status } = await stored();
    expect(fields).toMatchObject({ gross_weight_kg: 3480, net_weight_kg: 3120, package_count: 120, invoice_value: 48000 });
    expect(status).toBe("done");
  });

  it("each weight uses its own unit", () => {
    h.reply = reply(3.48, 3120, { gross_weight_kg: "t", net_weight_kg: "kg" });
    return stored().then(({ fields }) => expect(fields).toMatchObject({ gross_weight_kg: 3480, net_weight_kg: 3120 }));
  });

  it("kilograms, or a reply without units, is stored unchanged", async () => {
    h.reply = reply(3480, 3120, { gross_weight_kg: "kg", net_weight_kg: "kg" });
    expect((await stored()).fields).toMatchObject({ gross_weight_kg: 3480, net_weight_kg: 3120 });
    h.reply = reply(3480, 3120);
    expect((await stored()).fields).toMatchObject({ gross_weight_kg: 3480, net_weight_kg: 3120 });
  });

  it("an unexpected unit is treated as kilograms rather than failing the read", async () => {
    h.reply = reply(3480, 3120, { gross_weight_kg: "stone", net_weight_kg: null });
    expect((await stored()).fields).toMatchObject({ gross_weight_kg: 3480, net_weight_kg: 3120 });
  });

  it("a missing weight stays empty and gets no confidence", async () => {
    h.reply = reply(null, 6878.43, { gross_weight_kg: null, net_weight_kg: "lb" });
    await extractFields("s1", version, doc);
    const [, , , fields, conf] = h.saveExtraction.mock.calls.at(-1)!;
    expect(fields).toMatchObject({ gross_weight_kg: null, net_weight_kg: 3120 });
    expect(conf).not.toHaveProperty("gross_weight_kg");
  });

  it("keeps a good read when the model's reply after it fails", async () => {
    h.reply = reply(3480, 3120);
    h.script = ["fail-after"];
    const { fields, status } = await stored();
    expect(fields).toMatchObject({ gross_weight_kg: 3480, package_count: 120 });
    expect(status).toBe("done");
    expect(h.loopCalls).toBe(1);
  });

  it("tries a failed read once more before handing it to a person", async () => {
    h.reply = reply(3480, 3120);
    h.script = ["fail", "ok"];
    expect((await stored()).status).toBe("done");
    expect(h.loopCalls).toBe(2);

    h.script = ["fail", "fail"];
    h.loopCalls = 0;
    await extractFields("s1", version, doc);
    expect(h.loopCalls).toBe(2);
    expect(h.reportAgentError).toHaveBeenCalledOnce();
    expect(h.saveExtraction.mock.calls.at(-1)![5]).toBe("needs_review");
  });

  it("a file that looks like another type waits for a person and says so in the room", async () => {
    h.reply = { ...reply(3480, 3120), document_type: "packing_list" };
    await extractFields("s1", version, doc);
    const call = h.saveExtraction.mock.calls.at(-1)!;
    expect(call[5]).toBe("needs_review");
    expect(call[6]).toEqual({ detected_type: "packing_list" });
    expect(h.postMessage.mock.calls[0][2]).toMatch(/uploaded as the Commercial invoice \(v1\) but looks like a Packing list/);
    expect(h.createTask.mock.calls[0][2].title).toMatch(/it looks like a Packing list/);
  });

  it("the right type, 'other' or no judgement are read as usual, and a good read closes the review task", async () => {
    for (const t of ["commercial_invoice", "other", null]) {
      h.reply = { ...reply(3480, 3120), document_type: t };
      expect((await stored()).status).toBe("done");
    }
    expect(h.postMessage).not.toHaveBeenCalled();
    expect(h.tasksClosed).toHaveBeenCalledWith({ shipmentId: "s1", refId: "v1", status: "open" }, expect.anything());
  });
});

describe("recoverStaleReads", () => {
  const old = new Date(Date.now() - 60 * 60_000);
  const stuck = (over: Record<string, unknown>) => ({
    ...version, shipmentId: "s1", documentId: "d1", extraction_status: "pending", extracted_fields: null, createdAt: old, ...over,
  });

  it("reads a cut-off file again, claiming it first", async () => {
    h.reply = reply(3480, 3120);
    h.stale = [stuck({ readStartedAt: old, readAttempts: 1 })];
    expect(await recoverStaleReads("s1")).toBe(1);
    expect(h.updateOne.mock.calls[0]).toEqual([
      { _id: "v1", extraction_status: "pending", readStartedAt: old },
      { $set: { readStartedAt: expect.any(Date) }, $inc: { readAttempts: 1 } },
    ]);
    expect(h.saveExtraction.mock.calls.at(-1)![5]).toBe("done");
  });

  it("skips a file another run already claimed", async () => {
    h.stale = [stuck({})];
    h.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    expect(await recoverStaleReads("s1")).toBe(0);
    expect(h.saveExtraction).not.toHaveBeenCalled();
  });

  it("gives up after three reads: marked failed, with a task for the exporter", async () => {
    h.stale = [stuck({ readStartedAt: old, readAttempts: 3 })];
    expect(await recoverStaleReads("s1")).toBe(0);
    expect(h.updateOne.mock.calls[0][1]).toEqual({ $set: { extraction_status: "failed", readStartedAt: expect.any(Date) } });
    expect(h.saveExtraction).not.toHaveBeenCalled();
    expect(h.createTask).toHaveBeenCalledOnce();
  });
});
