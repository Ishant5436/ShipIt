"use client";

import { CircleAlert, CircleCheck, FileText } from "lucide-react";
import { Card, CardTitle, EmptyState, Pill, cx } from "@/components/ui";
import { CHECKED_FIELDS, checkDocuments, type FieldCheck } from "@/lib/doc-check";
import { DOC_LABEL } from "@/lib/types";
import { useRoom } from "./room-context";
import { Time } from "./time";

/**
 * Document mismatch checker: gross weight, net weight, package count and invoice
 * value side by side across the invoice, packing list, shipping bill and bill of lading, with
 * the file and version each value came from. The Document Auditor raises the
 * matching issues; this view shows the evidence.
 */
export function MismatchChecker() {
  const { room } = useRoom();
  const { sources, checks } = checkDocuments(room.documents, room.can.canSeeInvoice);
  const mismatches = checks.filter((c) => c.status === "mismatch");
  const currency = room.shipment.currency;

  if (sources.length < 2) {
    return (
      <EmptyState title="Not enough documents to compare">
        Upload at least two of the commercial invoice, packing list, shipping bill and bill of lading to check them against each other.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-3">
      <div
        role="status"
        className={cx(
          "flex items-start gap-2.5 rounded-2xl border p-3.5 text-sm",
          mismatches.length > 0 ? "border-[#f2c9c2] bg-[#fdf1ee] text-[#7a2723]" : "border-[#c7e6d3] bg-[#eefaf2] text-[#1f5e3d]",
        )}
      >
        {mismatches.length > 0 ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <p className="min-w-0">
          {mismatches.length > 0 ? (
            <>
              <span className="font-semibold">{mismatches.length} {mismatches.length === 1 ? "field differs" : "fields differ"}</span>{" "}
              across {sources.length} documents: {mismatches.map((m) => m.label.toLowerCase()).join(", ")}.
            </>
          ) : (
            <>
              <span className="font-semibold">All compared fields match</span> across {sources.length} documents.
            </>
          )}
        </p>
      </div>

      <Card className="p-3 sm:p-4">
        <CardTitle>Sources</CardTitle>
        <ul className="space-y-2">
          {sources.map(({ type, doc, version }) => (
            <li key={doc.id} className="flex min-w-0 items-start gap-2 text-xs">
              <FileText className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden />
              <span className="min-w-0">
                <span className="font-semibold text-ink">{DOC_LABEL[type]}</span>{" "}
                <span className="break-all text-muted">{version.fileName} (v{version.version})</span>
                <span className="block text-muted">
                  {version.uploadedByName}, <Time iso={version.createdAt} />
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <ul className="space-y-2.5">
        {checks.map((check) => (
          <FieldRow key={check.key} check={check} currency={currency} />
        ))}
      </ul>
    </div>
  );
}

function fmt(value: string | number | null, unit: string | undefined, currency: string) {
  if (value === null) return null;
  if (typeof value === "number") {
    if (!unit) return `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return `${value.toLocaleString("en-US")} ${unit}`;
  }
  return value;
}

const STATUS_PILL = {
  match: { tone: "green", text: "Match" },
  mismatch: { tone: "red", text: "Mismatch" },
  single: { tone: "muted", text: "One source" },
  missing: { tone: "muted", text: "Not read" },
  hidden: { tone: "muted", text: "Hidden for your role" },
} as const;

function FieldRow({ check, currency }: { check: FieldCheck; currency: string }) {
  const unit = CHECKED_FIELDS.find((f) => f.key === check.key)?.unit;
  const pill = STATUS_PILL[check.status];
  const mismatch = check.status === "mismatch";
  // The odd one out: a value that differs from the most common value.
  const counts = new Map<string, number>();
  for (const c of check.cells) if (c.value !== null) counts.set(String(c.value), (counts.get(String(c.value)) ?? 0) + 1);
  const majority = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const tie = [...counts.values()].filter((n) => n === counts.get(majority ?? "")).length > 1;

  return (
    <li className={cx("rounded-2xl border bg-paper p-3", mismatch ? "border-[#f2c9c2]" : "border-rose")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{check.label}</p>
        <Pill tone={pill.tone}>{pill.text}</Pill>
      </div>
      {check.status === "hidden" ? null : (
        <dl className="mt-2 grid gap-1.5">
          {check.cells.map((cell) => {
            const shown = fmt(cell.value, unit, currency);
            const odd = mismatch && cell.value !== null && (tie || String(cell.value) !== majority);
            return (
              <div
                key={cell.source.doc.id}
                className={cx(
                  "flex min-w-0 items-baseline justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs",
                  odd ? "bg-[#fde3df] text-[#7a2723]" : "bg-cream",
                )}
              >
                <dt className="min-w-0 truncate text-muted" title={cell.source.version.fileName}>
                  {DOC_LABEL[cell.source.type]} <span className="text-[11px]">v{cell.source.version.version}</span>
                </dt>
                <dd className={cx("shrink-0 tabular-nums", odd ? "font-bold" : "font-semibold text-ink")}>{shown ?? <span className="font-normal text-muted">not on file</span>}</dd>
              </div>
            );
          })}
        </dl>
      )}
    </li>
  );
}
