"use client";

import { useState, type FormEvent } from "react";
import { Check, LoaderCircle, PencilLine } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import type { RoomDocument, RoomVersion } from "@/server/room";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";

type Draft = Record<"consignee" | "hs_code" | "gross_weight_kg" | "net_weight_kg" | "package_count" | "incoterm" | "invoice_value", string>;

const str = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

/**
 * AG-06 human review: the exporter confirms or corrects the fields read from a
 * document. Open by default when the version needs review (no AI model, or low
 * confidence); otherwise behind "Edit fields". Saving wakes the Auditor, which
 * closes any mismatch the corrected figures resolve.
 */
export function FieldsReview({ doc, version: v }: { doc: RoomDocument; version: RoomVersion }) {
  const { room } = useRoom();
  const action = useAction();
  const needsReview = v.extractionStatus === "needs_review" || v.extractionStatus === "failed";
  const [open, setOpen] = useState(needsReview);
  const ex = v.extracted ?? {};
  const [d, setD] = useState<Draft>({
    consignee: str(ex.consignee),
    hs_code: str(ex.hs_code),
    gross_weight_kg: str(ex.gross_weight_kg),
    net_weight_kg: str(ex.net_weight_kg),
    package_count: str(ex.package_count),
    incoterm: str(ex.incoterm),
    invoice_value: str(ex.invoice_value),
  });
  const showInvoiceValue = doc.type === "commercial_invoice" && room.can.canSeeInvoice;

  if (!room.can.canApprove) return null;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-ink-2 hover:text-brand"
      >
        <PencilLine className="h-4 w-4" aria-hidden />
        Edit fields
      </button>
    );
  }

  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD((p) => ({ ...p, [k]: e.target.value }));
  // Thousands commas and spaces are allowed ("3,480.50"); anything else is refused,
  // so a typo such as "3480 kg" is never saved as an empty field.
  const toNum = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[,\s]/g, "")));
  const NUMBER_FIELDS: Array<[keyof Draft, string]> = [
    ["gross_weight_kg", "Gross weight"],
    ["net_weight_kg", "Net weight"],
    ["package_count", "Package count"],
    ...(showInvoiceValue ? [["invoice_value", "Invoice value"] as [keyof Draft, string]] : []),
  ];

  function submit(e: FormEvent) {
    e.preventDefault();
    const bad = NUMBER_FIELDS.find(([k]) => {
      const n = toNum(d[k]);
      return n !== null && !Number.isFinite(n);
    });
    const body = {
      consignee: d.consignee.trim() || null,
      hs_code: d.hs_code.trim() || null,
      gross_weight_kg: toNum(d.gross_weight_kg),
      net_weight_kg: toNum(d.net_weight_kg),
      package_count: toNum(d.package_count),
      incoterm: d.incoterm.trim().toUpperCase() || null,
      ...(showInvoiceValue ? { invoice_value: toNum(d.invoice_value) } : {}),
    };
    void action.run("fields", async () => {
      if (bad) throw new Error(`${bad[1]} must be a number, for example 3480.5`);
      return apiPost(`/api/shipments/${room.shipment.id}/versions/${v.id}/fields`, body);
    });
  }

  return (
    <form onSubmit={submit} className="mt-3 rounded-xl border border-rose bg-cream/60 p-3" noValidate>
      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-2">
        {needsReview ? "Confirm the fields on this document" : "Correct the fields"}
      </p>
      <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2 [&>*]:min-w-0">
        <Field label="Gross weight (kg)">
          <Input inputMode="decimal" value={d.gross_weight_kg} onChange={set("gross_weight_kg")} />
        </Field>
        <Field label="Net weight (kg)">
          <Input inputMode="decimal" value={d.net_weight_kg} onChange={set("net_weight_kg")} />
        </Field>
        <Field label="Packages">
          <Input inputMode="numeric" value={d.package_count} onChange={set("package_count")} />
        </Field>
        <Field label="HS code">
          <Input inputMode="numeric" value={d.hs_code} onChange={set("hs_code")} />
        </Field>
        <Field label="Consignee">
          <Input value={d.consignee} onChange={set("consignee")} />
        </Field>
        <Field label="Incoterm">
          <Input value={d.incoterm} onChange={set("incoterm")} maxLength={3} />
        </Field>
        {showInvoiceValue ? (
          <Field label={`Invoice value (${room.shipment.currency})`}>
            <Input inputMode="decimal" value={d.invoice_value} onChange={set("invoice_value")} />
          </Field>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="submit" disabled={action.busy}>
          {action.pending === "fields" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
          Save fields
        </Button>
        {!needsReview ? (
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        ) : null}
      </div>
      <ErrorLine message={action.error} />
    </form>
  );
}
