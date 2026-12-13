import { COMPARED_WITH_INVOICE, NUMERIC_RULES, TEXT_RULES, fieldLabel } from "@/agents/rules";
import type { DocType, ExtractedFieldKey } from "./types";
import type { RoomDocument, RoomVersion } from "@/server/room";

export const CHECKED_DOCS = ["commercial_invoice", ...COMPARED_WITH_INVOICE] as const;

type Rule = {
  field: ExtractedFieldKey;
  tolerance?: number;
  key?: (text: string) => string;
};

// Reuse the Auditor's text normalization, HS prefix and weight tolerance.
// Invoice value is a private, role-dependent extra comparison in the UI.
const rules: readonly Rule[] = [...NUMERIC_RULES, ...TEXT_RULES, { field: "invoice_value", tolerance: 0.005 }];

export type Source = { type: DocType; doc: RoomDocument; version: RoomVersion };
export type Cell = { source: Source; value: string | number | null };
export type FieldCheck = {
  key: ExtractedFieldKey;
  label: string;
  cells: Cell[];
  status: "match" | "mismatch" | "single" | "missing" | "hidden";
  spread: number | null;
};

function numericValue(raw: string | number): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  // Older reads may contain thousands separators and units. Never coerce blanks to zero.
  const digits = raw.trim().replace(/\s*(kg|pkgs?)$/i, "");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(digits)) return null;
  const n = Number(digits.replaceAll(",", ""));
  return Number.isFinite(n) ? n : null;
}

function compare(rule: Rule, sources: Source[], canSeeInvoice: boolean): FieldCheck {
  const key = rule.field;
  const label = fieldLabel(key);
  if (key === "invoice_value" && !canSeeInvoice) return { key, label, status: "hidden", cells: [], spread: null };

  let count = 0;
  let min = Infinity;
  let max = -Infinity;
  let first: string | undefined;
  let differs = false;
  const cells = sources.map(source => {
    const v = source.version;
    const raw = v.extractionStatus === "done" || v.extractionStatus === "needs_review" ? v.extracted?.[key] : null;
    let value: Cell["value"] = null;
    if (raw != null && rule.key) {
      const normalized = rule.key(String(raw));
      if (normalized) {
        first ??= normalized;
        if (normalized !== first) differs = true;
        value = String(raw).trim();
      }
    } else if (raw != null) {
      value = numericValue(raw);
      if (value !== null) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    }
    if (value !== null) count++;
    return { source, value };
  });
  const spread = rule.key || count < 2 ? null : max - min;
  if (spread !== null && spread > (rule.tolerance ?? 0) + 1e-9) differs = true;
  const status = count === 0 ? "missing" : count === 1 ? "single" : differs ? "mismatch" : "match";
  return { key, label, status, cells, spread };
}

export function checkDocuments(documents: RoomDocument[], canSeeInvoice: boolean) {
  const byType = new Map(documents.map(doc => [doc.type, doc]));
  const sources: Source[] = [];
  const excluded: RoomDocument[] = [];
  for (const type of CHECKED_DOCS) {
    const doc = byType.get(type);
    if (!doc) continue;
    const version = doc.versions.find(v => v.version === doc.currentVersion);
    if (!version || version.approval.status === "rejected" || (version.looksLike && version.extractionStatus !== "done")) excluded.push(doc);
    else sources.push({ type, doc, version });
  }
  const checks = rules.map(rule => compare(rule, sources, canSeeInvoice));
  return { sources, checks, excluded };
}
