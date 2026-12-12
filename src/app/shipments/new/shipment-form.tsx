"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Card, CardTitle, Field, Input, Select, Textarea } from "@/components/ui";
import { INCOTERMS, MODES } from "./options";

type FieldErrors = Record<string, string>;
type CreateResponse = { id?: string; code?: string; error?: string; fieldErrors?: FieldErrors };

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "AED", "SGD"];
const MODE_NAME: Record<(typeof MODES)[number], string> = { sea: "Sea", air: "Air", road: "Road" };

/** Create-shipment form. POSTs /api/shipments and opens the new room on its Partners tab. */
export function ShipmentForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const fieldError = (name: string) =>
    errors[name] ? (
      <span role="alert" className="text-xs text-danger">
        {errors[name]}
      </span>
    ) : null;
  const invalid = (name: string) => (errors[name] ? true : undefined);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "");
    const number = (key: string) => {
      const v = text(key).trim();
      return v === "" ? null : Number(v);
    };
    // datetime-local has no zone; convert in the browser so the server stores the right instant.
    const instant = (key: string) => {
      const v = text(key);
      const d = new Date(v);
      return v !== "" && !Number.isNaN(d.getTime()) ? d.toISOString() : v;
    };

    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const res = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: text("title"),
          origin: text("origin"),
          destination: text("destination"),
          mode: text("mode"),
          incoterm: text("incoterm"),
          cargo: text("cargo"),
          etd: instant("etd"),
          cutoff: instant("cutoff"),
          invoiceValue: number("invoiceValue"),
          freightRate: number("freightRate"),
          currency: text("currency"),
        }),
      });
      const data = (await res.json().catch(() => null)) as CreateResponse | null;
      if (res.ok && data?.id) {
        router.push(`/s/${data.id}?tab=partners`);
        return;
      }
      setErrors(data?.fieldErrors ?? {});
      setFormError(
        data?.fieldErrors ? "Check the highlighted fields and try again." : (data?.error ?? `Could not create the shipment (${res.status})`),
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not reach the server");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <Card className="p-6 sm:p-7">
        <CardTitle>Shipment basics</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Title" hint="A short name your partners will recognise.">
              <Input name="title" required maxLength={120} placeholder="Auto components to Rotterdam" aria-invalid={invalid("title")} />
              {fieldError("title")}
            </Field>
          </div>
          <Field label="Origin">
            <Input name="origin" required maxLength={80} placeholder="Nhava Sheva" aria-invalid={invalid("origin")} />
            {fieldError("origin")}
          </Field>
          <Field label="Destination">
            <Input name="destination" required maxLength={80} placeholder="Rotterdam" aria-invalid={invalid("destination")} />
            {fieldError("destination")}
          </Field>
          <Field label="Mode">
            <Select name="mode" defaultValue="sea" aria-invalid={invalid("mode")}>
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_NAME[m]}
                </option>
              ))}
            </Select>
            {fieldError("mode")}
          </Field>
          <Field label="Incoterm">
            <Select name="incoterm" defaultValue="FOB" aria-invalid={invalid("incoterm")}>
              {INCOTERMS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            {fieldError("incoterm")}
          </Field>
          <div className="sm:col-span-2">
            <Field label="Cargo description">
              <Textarea name="cargo" required rows={3} maxLength={500} placeholder="120 cartons of brake assemblies, HS 8708" aria-invalid={invalid("cargo")} />
              {fieldError("cargo")}
            </Field>
          </div>
        </div>
      </Card>

      <Card className="p-6 sm:p-7">
        <CardTitle>Dates</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ETD" hint="Estimated departure of the vessel, flight or truck.">
            <Input type="datetime-local" name="etd" required aria-invalid={invalid("etd")} />
            {fieldError("etd")}
          </Field>
          <Field label="Cutoff" hint="Last moment for documents and gate-in.">
            <Input type="datetime-local" name="cutoff" required aria-invalid={invalid("cutoff")} />
            {fieldError("cutoff")}
          </Field>
        </div>
      </Card>

      <Card className="p-6 sm:p-7">
        <CardTitle>Values</CardTitle>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Invoice value" hint="Shown to the exporter, customs broker and admin only.">
            <Input type="number" name="invoiceValue" inputMode="decimal" min="0" step="any" placeholder="48000" aria-invalid={invalid("invoiceValue")} />
            {fieldError("invoiceValue")}
          </Field>
          <Field label="Freight rate" hint="Shown to the exporter, forwarder and admin only.">
            <Input type="number" name="freightRate" inputMode="decimal" min="0" step="any" placeholder="2150" aria-invalid={invalid("freightRate")} />
            {fieldError("freightRate")}
          </Field>
          <Field label="Currency">
            <Select name="currency" defaultValue="USD" aria-invalid={invalid("currency")}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            {fieldError("currency")}
          </Field>
        </div>
      </Card>

      {formError ? (
        <p role="alert" className="rounded-xl border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">
          {formError}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <ButtonLink href="/dashboard" variant="secondary" className="min-h-12 px-6">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={busy} className="min-h-12 px-7">
          {busy ? "Creating..." : "Create shipment"}
        </Button>
      </div>
    </form>
  );
}
