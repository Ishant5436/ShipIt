import type { DocType, ExtractedFieldKey } from "./types";
import type { RoomDocument, RoomVersion } from "@/server/room";

/**
 * Cross-document field check behind the chat's mismatch checker. Pure: it reads
 * the room's document views and returns, per field, each source's value and
 * whether the sources agree.
 */

/** The documents the checker reads, in column order. */
export const CHECKED_DOCS = ["commercial_invoice", "packing_list", "bill_of_lading"] as const satisfies readonly DocType[];

/** The fields compared across those documents. */
export const CHECKED_FIELDS: Array<{ key: ExtractedFieldKey; label: string; unit?: string; restricted?: boolean }> = [
  { key: "gross_weight_kg", label: "Gross weight", unit: "kg" },
  { key: "net_weight_kg", label: "Net weight", unit: "kg" },
  { key: "package_count", label: "Package count", unit: "pkgs" },
  { key: "invoice_value", label: "Invoice value", restricted: true },
];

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
    if (doc && version) sources.push({ type, doc, version });
  }

  const checks = CHECKED_FIELDS.map(({ key, label, restricted }) => {
    const cells: Cell[] = sources.map((source) => {
      const raw = source.version.extracted?.[key];
      return { source, value: raw === undefined || raw === null ? null : raw };
    });
    const present = cells.filter((c) => c.value !== null);
    const distinct = new Set(present.map((c) => String(c.value).trim().toLowerCase()));
    let status: FieldCheck["status"];
    if (restricted && !canSeeInvoice) status = "hidden";
    else if (present.length === 0) status = "missing";
    else if (present.length === 1) status = "single";
    else status = distinct.size > 1 ? "mismatch" : "match";
    return { key, label, cells, status };
  });
  return { sources, checks };
}

