import { WEIGHT_TOLERANCE_KG } from "@/agents/rules";
import type { DocType, ExtractedFieldKey } from "./types";
import type { RoomDocument, RoomVersion } from "@/server/room";

/**
 * Cross-document field check behind the chat's mismatch checker. Pure: it reads
 * the room's document views and returns, per field, each source's value and
 * whether the sources agree.
 */

/** The documents the checker reads, in column order. */
export const CHECKED_DOCS = ["commercial_invoice", "packing_list", "shipping_bill", "bill_of_lading"] as const satisfies readonly DocType[];

/**
 * The fields compared across those documents. Numbers agree when they are
 * within `tolerance` of each other, the same rule the Document Auditor uses
 * (agents/rules.ts), so the checker and the auditor's issues never disagree.
 */
export const CHECKED_FIELDS: Array<{ key: ExtractedFieldKey; label: string; unit?: string; restricted?: boolean; tolerance: number }> = [
  { key: "gross_weight_kg", label: "Gross weight", unit: "kg", tolerance: WEIGHT_TOLERANCE_KG },
  { key: "net_weight_kg", label: "Net weight", unit: "kg", tolerance: WEIGHT_TOLERANCE_KG },
  { key: "package_count", label: "Package count", unit: "pkgs", tolerance: 0 },
  { key: "invoice_value", label: "Invoice value", restricted: true, tolerance: 0.005 },
];

/** A value as a number, when it is one ("3,480" and "3480 kg" count); otherwise null. */
function asNumber(v: string | number): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(v.replace(/,/g, "").replace(/[^\d.+-]/g, ""));
  return v.trim() !== "" && Number.isFinite(n) ? n : null;
}

/** True when every value agrees: numbers within the tolerance, anything else as trimmed, case-blind text. */
function valuesAgree(values: Array<string | number>, tolerance: number): boolean {
  const nums = values.map(asNumber);
  if (nums.every((n): n is number => n !== null)) return Math.max(...nums) - Math.min(...nums) <= tolerance + 1e-9;
  return new Set(values.map((v) => String(v).trim().toLowerCase())).size <= 1;
}

export type Source = { type: DocType; doc: RoomDocument; version: RoomVersion };
export type Cell = { source: Source; value: string | number | null };
export type FieldCheck = {
  key: ExtractedFieldKey;
  label: string;
  cells: Cell[];
  status: "match" | "mismatch" | "single" | "missing" | "hidden";
};

function currentVersion(doc: RoomDocument): RoomVersion | undefined {
  return doc.versions.find((v) => v.version === doc.currentVersion) ?? doc.versions[0];
}

/** Compares each field across the latest version of every checked document. Pure, so it can be tested. */
export function checkDocuments(documents: RoomDocument[], canSeeInvoice: boolean): { sources: Source[]; checks: FieldCheck[] } {
  const sources: Source[] = [];
  for (const type of CHECKED_DOCS) {
    const doc = documents.find((d) => d.type === type);
    const version = doc ? currentVersion(doc) : undefined;
    // A file that looks like another type stays out until the exporter confirms it, as in the Auditor.
    const misfiled = version?.looksLike && version.extractionStatus !== "done";
    if (doc && version && !misfiled) sources.push({ type, doc, version });
  }

  const checks = CHECKED_FIELDS.map(({ key, label, restricted, tolerance }) => {
    const cells: Cell[] = sources.map((source) => {
      const raw = source.version.extracted?.[key];
      return { source, value: raw === undefined || raw === null ? null : raw };
    });
    const present = cells.filter((c) => c.value !== null);
    let status: FieldCheck["status"];
    if (restricted && !canSeeInvoice) status = "hidden";
    else if (present.length === 0) status = "missing";
    else if (present.length === 1) status = "single";
    else status = valuesAgree(present.map((c) => c.value as string | number), tolerance) ? "match" : "mismatch";
    return { key, label, cells, status };
  });
  return { sources, checks };
}

