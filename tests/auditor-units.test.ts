import { beforeEach, describe, expect, it, vi } from "vitest";
import { toKilograms } from "@/agents/rules";
import type { DocumentRec, DocumentVersion } from "@/lib/types";

/**
 * The model reports weights as printed plus their unit; the auditor stores
 * kilograms. These run extract_fields with a stand-in model reply.
 */
const h = vi.hoisted(() => ({
  reply: null as unknown,
  saveExtraction: vi.fn(),
  reportAgentError: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ modes: { ai: true }, env: {} }));
vi.mock("@/lib/storage", () => ({ readObjectBytes: async () => new Uint8Array([37, 80, 68, 70]) }));
vi.mock("@/lib/audit", () => ({ agentActor: () => ({ type: "agent", id: "auditor", name: "Document Auditor" }) }));
vi.mock("@/lib/db", () => ({ cols: async () => ({ tasks: { findOne: async () => ({ _id: "already-open" }) } }) }));
vi.mock("@/lib/ops", () => ({
  saveExtraction: h.saveExtraction,
  createTask: vi.fn(),
  flagIssue: vi.fn(),
  postMessage: vi.fn(),
  resolveIssueByAgent: vi.fn(),
}));
vi.mock("@/agents/ai", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/agents/ai")>();
  return {
    ...real,
    reportAgentError: h.reportAgentError,
    // Stands in for Gemini/Claude: calls record_fields once with the prepared reply.
    runToolLoop: async (opts: { handlers: Record<string, (input: unknown) => Promise<string>> }) => {
      await opts.handlers.record_fields(h.reply);
      return {};
    },
  };
});

const { extractFields } = await import("@/agents/auditor");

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
  h.saveExtraction.mockReset();
  h.reportAgentError.mockReset();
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
});
