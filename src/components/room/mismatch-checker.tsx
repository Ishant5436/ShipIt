"use client";

import { useMemo } from "react";
import { ArrowUpRight, CircleAlert, CircleCheck } from "lucide-react";
import { Pill, cx } from "@/components/ui";
import { checkDocuments, type FieldCheck } from "@/lib/doc-check";
import { DOC_LABEL, type DocType } from "@/lib/types";
import { useRoom } from "./room-context";
import { DocumentReadiness } from "./document-readiness";
import { Time } from "./time";

type OpenDocument = (docId?: string, type?: DocType) => void;

export function MismatchChecker({ onOpen }: { onOpen: OpenDocument }) {
  const { room } = useRoom();
  const { documents, can: { canSeeInvoice } } = room;
  const { sources, checks, excluded } = useMemo(() => checkDocuments(documents, canSeeInvoice), [documents, canSeeInvoice]);
  const differences = checks.filter(c => c.status === "mismatch");
  const matches = checks.filter(c => c.status === "match");
  const incomplete = checks.filter(c => c.status === "single" || c.status === "missing");
  const unfinished = sources.filter(s => s.version.extractionStatus !== "done");
  const ready = !unfinished.length && !excluded.length && matches.length > 0;
  const currency = room.shipment.currency;
  const summary = differences.length
    ? `${differences.length} ${differences.length === 1 ? "field differs" : "fields differ"}`
    : sources.length < 2 ? "Two document types needed"
    : !matches.length ? "No shared fields to compare yet"
    : ready ? "Compared fields agree" : "Preliminary comparison";

  return (
    <div className="space-y-3">
      <div role="status" className={cx("rounded-2xl border p-3.5 text-sm",
        differences.length ? "border-[#f2c9c2] bg-[#fdf1ee] text-[#7a2723]" :
        ready ? "border-[#c7e6d3] bg-[#eefaf2] text-[#1f5e3d]" : "border-rose bg-cream")}>
        <p className="flex items-center gap-2 font-semibold">
          {ready && !differences.length ? <CircleCheck className="size-4" aria-hidden /> : <CircleAlert className="size-4" aria-hidden />}
          {summary}
        </p>
        <p className="mt-1 text-xs">{sources.length} sources · {matches.length} matched · {incomplete.length} not compared</p>
        {differences.length > 0 && <p className="mt-2 text-xs">Checks compare all available sources. The Auditor raises issues for differences against the invoice, excluding private invoice values.</p>}
        {sources.length < 2 && <p className="mt-2 text-xs">Use two different types from the invoice, packing list, shipping bill, bill of lading, waybills or shipping instructions.</p>}
        {unfinished.some(s => s.version.extractionStatus === "pending") && <p className="mt-2 text-xs">Reading files. Checks refresh automatically.</p>}
        {!ready && sources.length >= 2 && !differences.length && !unfinished.length && !excluded.length &&
          <p className="mt-2 text-xs">Confirm the same field on at least two documents.</p>}
      </div>

      <DocumentReadiness onOpen={onOpen} />
      {excluded.map(doc => (
        <button key={doc.id} onClick={() => onOpen(doc.id)} className="block text-left text-sm font-semibold text-brand underline">
          {doc.versions.find(v => v.version === doc.currentVersion)?.approval.status === "rejected"
            ? "Replace rejected" : "Review excluded"} {DOC_LABEL[doc.type].toLowerCase()}
        </button>
      ))}
      {unfinished.filter(s => s.version.extractionStatus !== "pending").map(({ doc, type, version }) => (
        <button key={doc.id} onClick={() => onOpen(doc.id)} className="block text-left text-sm font-semibold text-brand underline">
          {DOC_LABEL[type]} · {version.extractionStatus === "failed" ? "Read failed" : "Review fields"}
        </button>
      ))}

      {differences.map(check => <FieldRow key={check.key} check={check} currency={currency} onOpen={onOpen} />)}

      {sources.length >= 2 && <div className="divide-y divide-rose rounded-2xl border border-rose bg-paper px-3 text-sm">
        {[{ label: "Matching fields", rows: matches }, { label: "Missing or single source", rows: incomplete }].map(({ label, rows }) =>
          rows.length > 0 && <details key={label}>
            <summary className="cursor-pointer py-3 font-semibold">{label} ({rows.length})</summary>
            <div className="space-y-2 pb-3">
              {rows.map(check => <FieldRow key={check.key} check={check} currency={currency} onOpen={onOpen} />)}
            </div>
          </details>
        )}
        <details>
          <summary className="cursor-pointer py-3 font-semibold">Source files ({sources.length})</summary>
          {sources.map(({ type, doc, version }) => (
            <button key={doc.id} onClick={() => onOpen(doc.id)} className="block pb-3 text-left text-xs">
              <span className="font-semibold text-brand underline">{DOC_LABEL[type]} · v{version.version}</span>
              <span className="block break-all">{version.fileName}</span>
              <span className="text-muted">{version.uploadedByName} · <Time iso={version.createdAt} /></span>
            </button>
          ))}
        </details>
        {!canSeeInvoice && <p className="py-2 text-xs text-muted">Invoice value hidden for your role.</p>}
      </div>}
      <button className="min-h-10 text-sm font-semibold text-brand underline" onClick={() => onOpen()}>{room.shipment.status === "closed" ? "View documents" : "Upload or review documents"}</button>
    </div>
  );
}

function format(value: string | number, key: FieldCheck["key"], currency: string) {
  if (typeof value === "string") return value;
  const n = value.toLocaleString("en-US", { maximumFractionDigits: 6 });
  if (key === "invoice_value") return currency + " " + value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  return key === "package_count" ? n + " pkgs" : n + " kg";
}

function FieldRow({ check, currency, onOpen }: { check: FieldCheck; currency: string; onOpen: OpenDocument }) {
  const mismatch = check.status === "mismatch";
  return (
    <div className={cx("rounded-xl border bg-paper p-3", mismatch ? "border-[#f2c9c2]" : "border-rose")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{check.label}</h3>
        {mismatch && <Pill tone="red">{check.spread == null ? "Mismatch" : format(check.spread, check.key, currency) + " apart"}</Pill>}
      </div>
      <dl className="mt-2 divide-y divide-rose text-xs">
        {check.cells.map(({ source: { doc, type, version }, value }) => (
          <div key={doc.id} className="flex flex-wrap items-center justify-between gap-x-2 py-1">
            <dt>
              <button onClick={() => onOpen(doc.id)} className="inline-flex min-h-8 items-center gap-1 text-left font-medium text-teal underline underline-offset-2">
                {DOC_LABEL[type]} v{version.version}<ArrowUpRight aria-hidden className="size-3" />
              </button>
            </dt>
            <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">
              {value == null ? <span className="font-normal text-muted">Unavailable</span> : format(value, check.key, currency)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
