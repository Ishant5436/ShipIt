import { EXPORTER_REQUIRED_DOCS, MILESTONE_DOC_GATES } from "./flows";
import type { DocType, HealthBand } from "./types";

export type FleetItem = { id: string; created: string; status: HealthBand | "closed" };
export type Range = "7d" | "6m" | "12m";

// Use one calendar for both server rendering and the browser. The dashboard uses IST.
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
export const reportingDate = (at: Date) => calendar.format(at);
const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const fullLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const dateLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function volumeSeries(items: FleetItem[], today: string, range: Range) {
  const daily = range === "7d";
  const length = daily ? 7 : range === "6m" ? 6 : 12;
  const counts = new Map<string, number>();
  for (const { created } of items) {
    const key = daily ? created : created.slice(0, 7);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const [year, month, day] = today.split("-").map(Number);
  return Array.from({ length }, (_, index) => {
    const offset = index - length + 1;
    const d = new Date(Date.UTC(year, month - 1 + (daily ? 0 : offset), daily ? day + offset : 1));
    const key = d.toISOString().slice(0, daily ? 10 : 7);
    return { key, count: counts.get(key) ?? 0, label: (daily ? dateLabel : monthLabel).format(d),
      title: daily ? dateLabel.format(d) + " " + d.getUTCFullYear() : fullLabel.format(d) };
  });
}

type FileSummary = {
  id: string; type: DocType; currentVersion: number;
  versions: { version: number; approval: { status: "approved" | "pending" | "rejected" } }[];
};

export function documentReadiness(documents: FileSummary[], milestones: { key: string }[]) {
  // Stored milestones include legacy shipments. Optional files count only when supplied.
  const types = new Set(EXPORTER_REQUIRED_DOCS);
  for (const { key } of milestones) {
    const required = MILESTONE_DOC_GATES[key];
    if (required) types.add(required);
  }
  const files = new Map(documents.map(doc => [doc.type, doc]));
  for (const doc of documents) types.add(doc.type);
  return [...types].map(type => {
    const doc = files.get(type);
    const current = doc?.versions.find(v => v.version === doc.currentVersion);
    return { type, id: doc?.id, status: current?.approval.status ?? "missing" as const };
  });
}

export type Offer = {
  id: string; provider: string; currency: string; amount: number; transitDays?: number | null;
};

export function compareOffers(offers: Offer[], metric: "price" | "days") {
  const groups = new Map<string, (Offer & { value: number })[]>();
  for (const offer of offers) {
    const value = metric === "price" ? offer.amount : offer.transitDays;
    if (value == null || !Number.isFinite(value) || value <= 0) continue;
    const unit = metric === "price" ? offer.currency : "days";
    const group = groups.get(unit) ?? [];
    group.push({ ...offer, value });
    groups.set(unit, group);
  }
  return Array.from(groups, ([unit, rows]) => {
    rows.sort((a, b) => a.value - b.value);
    const max = rows[rows.length - 1].value;
    return { unit, rows: rows.map(row => ({ ...row, width: 100 * row.value / max,
      best: rows.length > 1 && row.value === rows[0].value })) };
  });
}
