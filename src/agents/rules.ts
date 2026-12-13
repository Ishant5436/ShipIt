import { MILESTONES, type ExtractedFieldKey, type ExtractedFields, type Role, type Task } from "@/lib/types";

/**
 * Pure decision rules for the agents (AG-01..AG-08). Imported by
 * auditor.ts, coordinator.ts and by tests/*.test.ts. It must not import
 * anything that touches Mongo or next/server, so it runs in plain vitest.
 */

const HOUR_MS = 60 * 60 * 1000;

/** Weights may differ by this many kg before they count as a mismatch. */
export const WEIGHT_TOLERANCE_KG = 0.5;

/** A field is routed to a human when its confidence is below this value (AG-06). */
export const CONFIDENCE_THRESHOLD = 0.7;

/**
 * Units a document may print its weights in. The model reports the unit it
 * saw and the number as printed; the conversion happens here, exactly, rather
 * than in the model. "t" is the metric tonne (1,000 kg), often written MT.
 */
export const WEIGHT_UNITS = ["kg", "lb", "t"] as const;
export type WeightUnit = (typeof WEIGHT_UNITS)[number];
const KG_PER_UNIT: Record<WeightUnit, number> = { kg: 1, lb: 0.45359237, t: 1000 };

/** Converts a printed weight to kilograms, rounded to 2 decimals. An unknown or missing unit is taken as kg. */
export function toKilograms(value: number | null, unit: WeightUnit | null | undefined): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const kg = value * KG_PER_UNIT[unit ?? "kg"];
  return Math.round(kg * 100) / 100;
}

/** Minimum gap between nudges, and between the last nudge and escalation. */
export const NUDGE_GAP_MS = 2 * HOUR_MS;

export type MismatchSeverity = "low" | "medium" | "high";

export type FieldMismatch = {
  field: ExtractedFieldKey;
  a: string | number;
  b: string | number;
  severity: MismatchSeverity;
};

const normText = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const hs6 = (s: string) => s.replace(/\D/g, "").slice(0, 6);

const present = <T>(v: T | null | undefined): v is T => v !== null && v !== undefined;

type NumericField = "gross_weight_kg" | "net_weight_kg" | "package_count";
type TextField = "consignee" | "incoterm" | "hs_code";

export const NUMERIC_RULES: ReadonlyArray<{ field: NumericField; tolerance: number; severity: MismatchSeverity }> = [
  { field: "gross_weight_kg", tolerance: WEIGHT_TOLERANCE_KG, severity: "high" },
  { field: "net_weight_kg", tolerance: WEIGHT_TOLERANCE_KG, severity: "medium" },
  { field: "package_count", tolerance: 0, severity: "medium" },
];

export const TEXT_RULES: ReadonlyArray<{ field: TextField; key: (s: string) => string; severity: MismatchSeverity }> = [
  { field: "consignee", key: normText, severity: "medium" },
  { field: "hs_code", key: hs6, severity: "medium" },
  { field: "incoterm", key: normText, severity: "low" },
];

/**
 * AG-04: compare the fields the commercial invoice and the packing list share.
 * A field is skipped when either side has no value. invoice_value is never
 * compared (the packing list does not carry it, and it is restricted by NFR-07).
 */
export function compareFields(invoice: ExtractedFields, packing: ExtractedFields): FieldMismatch[] {
  const out: FieldMismatch[] = [];
  for (const rule of NUMERIC_RULES) {
    const a = invoice[rule.field];
    const b = packing[rule.field];
    if (!present(a) || !present(b)) continue;
    if (Math.abs(a - b) > rule.tolerance) out.push({ field: rule.field, a, b, severity: rule.severity });
  }
  for (const rule of TEXT_RULES) {
    const a = invoice[rule.field];
    const b = packing[rule.field];
    if (!present(a) || !present(b)) continue;
    const ka = rule.key(a);
    const kb = rule.key(b);
    if (ka === "" || kb === "") continue;
    if (ka !== kb) out.push({ field: rule.field, a: a.trim(), b: b.trim(), severity: rule.severity });
  }
  return out.sort((x, y) => FIELD_ORDER.indexOf(x.field) - FIELD_ORDER.indexOf(y.field));
}

const FIELD_ORDER: ExtractedFieldKey[] = [
  "gross_weight_kg",
  "net_weight_kg",
  "package_count",
  "consignee",
  "hs_code",
  "incoterm",
  "invoice_value",
];

const FIELD_LABEL: Record<ExtractedFieldKey, string> = {
  consignee: "Consignee",
  hs_code: "HS code",
  gross_weight_kg: "Gross weight",
  net_weight_kg: "Net weight",
  package_count: "Package count",
  incoterm: "Incoterm",
  invoice_value: "Invoice value",
};

export const fieldLabel = (f: ExtractedFieldKey) => FIELD_LABEL[f];

/** Human text for a compared value, for example "1,250 kg". */
export function formatFieldValue(field: ExtractedFieldKey, v: string | number): string {
  if (typeof v === "string") return v;
  const n = v.toLocaleString("en-US");
  return field === "gross_weight_kg" || field === "net_weight_kg" ? `${n} kg` : n;
}

/** The documents the Auditor checks against the commercial invoice, with the same rules for each. */
export const COMPARED_WITH_INVOICE = ["packing_list", "shipping_bill", "bill_of_lading", "shipping_instructions", "air_waybill", "road_waybill"] as const;
export type ComparedDoc = (typeof COMPARED_WITH_INVOICE)[number];
export const COMPARED_LABEL: Record<ComparedDoc, string> = {
  air_waybill: "air waybill",
  road_waybill: "road waybill",
  packing_list: "packing list",
  shipping_bill: "shipping bill",
  shipping_instructions: "shipping instructions",
  bill_of_lading: "bill of lading",
};

/** Which document an open mismatch issue was compared against (issues from before this field mean the packing list). */
export const issueAgainst = (i: { against?: string | null }): ComparedDoc =>
  (COMPARED_WITH_INVOICE as readonly string[]).includes(i.against ?? "") ? (i.against as ComparedDoc) : "packing_list";

/** Issue title, for example: "Gross weight mismatch: invoice 1,250 kg vs packing list 1,180 kg". */
export function mismatchTitle(m: FieldMismatch, against: ComparedDoc = "packing_list"): string {
  return `${FIELD_LABEL[m.field]} mismatch: invoice ${formatFieldValue(m.field, m.a)} vs ${COMPARED_LABEL[against]} ${formatFieldValue(m.field, m.b)}`;
}

/**
 * Which open Auditor mismatch issues the current documents no longer support.
 * Deliberately conservative: nothing is closed unless BOTH current versions
 * have reviewed fields ("done") and the issue's field is present on both sides,
 * so an empty or failed extraction can never "fix" a mismatch. Issues a person
 * raised are never touched.
 *   fixed       the field now matches
 *   superseded  the field still disagrees, but with different values (a new issue replaces it)
 */
export type StaleIssue = { id: string; field: ExtractedFieldKey; reason: "fixed" | "superseded" };

export function staleMismatchIssues(
  open: Array<{ id: string; title: string; source: string; field?: string | null; against?: string | null }>,
  invoice: { status: string; fields: ExtractedFields | null },
  packing: { status: string; fields: ExtractedFields | null },
  against: ComparedDoc = "packing_list",
  mismatches?: readonly FieldMismatch[],
): StaleIssue[] {
  if (invoice.status !== "done" || packing.status !== "done" || !invoice.fields || !packing.fields) return [];
  const present = (v: unknown) => v !== null && v !== undefined && v !== "";
  const current = new Map((mismatches ?? compareFields(invoice.fields, packing.fields)).map((m) => [m.field as string, mismatchTitle(m, against)]));
  const out: StaleIssue[] = [];
  for (const i of open) {
    // Only this pair's issues: a fixed packing list never closes a bill of lading issue.
    if (i.source !== "agent:auditor" || !i.field || issueAgainst(i) !== against) continue;
    const field = i.field as ExtractedFieldKey;
    if (!present(invoice.fields[field]) || !present(packing.fields[field])) continue;
    const title = current.get(field);
    if (title === undefined) out.push({ id: i.id, field, reason: "fixed" });
    else if (title !== i.title) out.push({ id: i.id, field, reason: "superseded" });
  }
  return out;
}

export type CoordinatorAction = "none" | "nudge" | "escalate";

/**
 * AG-01/AG-02: only open tasks past their due date count. First nudge as soon as
 * the task is late, a second nudge 2 h later, escalation to the exporter 2 h after
 * that (two nudges inside 4 h). The model never decides whether to nudge.
 */
export function decideCoordinatorAction(
  task: Pick<Task, "status" | "dueAt" | "nudge_count" | "lastNudgedAt" | "escalatedAt">,
  now: Date,
): CoordinatorAction {
  if (task.status !== "open") return "none";
  if (!task.dueAt || task.dueAt.getTime() >= now.getTime()) return "none";
  if (task.escalatedAt) return "none";
  if (task.nudge_count <= 0) return "nudge";
  const sinceLast = task.lastNudgedAt ? now.getTime() - task.lastNudgedAt.getTime() : Number.POSITIVE_INFINITY;
  if (sinceLast < NUDGE_GAP_MS) return "none";
  return task.nudge_count === 1 ? "nudge" : "escalate";
}

export type NextTask = { title: string; assigneeRole: Role; dueInHours: number; milestoneKey: string };

const NEXT_TASK_TITLE: Record<string, { title: string; dueInHours: number }> = {
  booking_confirmed: { title: "Confirm the booking with the carrier", dueInHours: 24 },
  picked_up: { title: "Pick up the cargo from the exporter", dueInHours: 24 },
  gate_in: { title: "Gate in the cargo at the port", dueInHours: 24 },
  customs_cleared: { title: "File the shipping bill and clear customs", dueInHours: 24 },
  loaded: { title: "Confirm cargo loading", dueInHours: 24 },
  airport_in: { title: "Confirm receipt at the airport", dueInHours: 24 },
  depot_in: { title: "Confirm receipt at the dispatch depot", dueInHours: 24 },
  awb_issued: { title: "Issue the air waybill", dueInHours: 24 },
  road_waybill_issued: { title: "Issue the road waybill", dueInHours: 24 },
  bl_issued: { title: "Issue the bill of lading", dueInHours: 24 },
  closed: { title: "Review the file and close the shipment", dueInHours: 48 },
};

/** AG-01: the task for the milestone that follows `doneKey`; null after the last one or for an unknown key. */
export function nextTaskForMilestone(doneKey: string, steps: readonly { key: string; label: string; owner: Role }[] = MILESTONES): NextTask | null {
  const idx = steps.findIndex((m) => m.key === doneKey);
  if (idx < 0) return null;
  const next = steps[idx + 1];
  if (!next) return null;
  const t = NEXT_TASK_TITLE[next.key] ?? { title: `Complete: ${next.label}`, dueInHours: 24 };
  return { title: t.title, assigneeRole: next.owner, dueInHours: t.dueInHours, milestoneKey: next.key };
}

/** AG-06: field names whose extraction confidence is below the threshold, in a stable order. */
export function lowConfidenceFields(conf: Record<string, number>, threshold = CONFIDENCE_THRESHOLD): string[] {
  return Object.entries(conf)
    .filter(([, v]) => v < threshold)
    .map(([k]) => k)
    .sort();
}
