"use client";

import { compareOffers } from "@/lib/analytics";
import { OfferComparison } from "@/components/offer-comparison";
import { useState, type FormEvent } from "react";
import { Check, Clock3, LoaderCircle, Send } from "lucide-react";
import { Button, Card, EmptyState, Field, Input, Pill, SectionLabel, fmtDate, fmtMoney } from "@/components/ui";
import type { RoomData } from "@/server/room";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";

type RoomQuote = RoomData["quotes"][number];

/**
 * Freight quotes. The forwarder sends quotes while booking is open; the
 * exporter compares them (cheapest and fastest are marked) and accepts one,
 * which sets the shipment's freight rate. Only roles allowed to see the
 * freight rate receive quotes at all (NFR-07).
 */
export function Quotes() {
  const { room, now } = useRoom();
  if (!room.can.canSeeQuotes) return null;
  const quotes = room.quotes.map(q => q.status === "open" && q.validUntil && Date.parse(q.validUntil) <= now ? { ...q, expired: true } : q);
  const live = quotes.filter(q => q.status === "open" && !q.expired);
  const bestIds = (metric: "price" | "days") => new Set(compareOffers(live, metric)
    .flatMap(group => group.rows.filter(row => row.best).map(row => row.id)));
  const cheapest = bestIds("price");
  const fastest = bestIds("days");

  return (
    <div className="space-y-4">
      <SectionLabel index="08">Freight quotes</SectionLabel>
      <OfferComparison offers={live.map(q => ({ ...q, id: "quote-" + q.id }))} />
      {room.can.canPostQuote ? <QuoteForm /> : null}
      {room.quotes.length === 0 ? (
        <EmptyState title="No quotes yet">
          {room.can.canPostQuote ? "Send the exporter your price, transit time and validity." : "The forwarder's quotes will appear here."}
        </EmptyState>
      ) : (
        <div className="grid gap-3">
          {quotes.map((q) => (
            <QuoteCard key={q.id} q={q} cheapest={cheapest.has(q.id)} fastest={fastest.has(q.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function QuoteCard({ q, cheapest, fastest }: { q: RoomQuote; cheapest: boolean; fastest: boolean }) {
  const { room } = useRoom();
  const action = useAction();
  const open = q.status === "open" && !q.expired;
  const statusPill =
    q.status === "accepted" ? (
      <Pill tone="green">Accepted</Pill>
    ) : q.status === "declined" ? (
      <Pill tone="muted">Declined</Pill>
    ) : q.expired ? (
      <Pill tone="amber">Expired</Pill>
    ) : (
      <Pill tone="muted">Open</Pill>
    );

  return (
    <Card id={"quote-" + q.id} tabIndex={-1} className={q.status === "accepted" ? "border-ok/40" : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium text-ink">{q.provider}</p>
          <p className="text-xs text-muted">
            by {q.createdByName}, {fmtDate(q.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {open && cheapest ? <Pill tone="brand">Cheapest</Pill> : null}
          {open && fastest ? <Pill tone="ink">Fastest</Pill> : null}
          {statusPill}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
        <p className="font-display text-3xl leading-none text-ink">{fmtMoney(q.amount, q.currency)}</p>
        <p className="inline-flex items-center gap-1 text-sm text-ink-2">
          <Clock3 className="h-4 w-4" aria-hidden />
          {q.transitDays == null ? "Transit time unavailable" : `${q.transitDays} days transit`}
        </p>
        {q.validUntil && <p className="text-xs text-muted">Valid until {fmtDate(q.validUntil)}</p>}
      </div>
      {q.note ? <p className="mt-2 break-words text-sm text-ink-2">{q.note}</p> : null}
      {open && room.can.canAcceptQuote ? (
        <div className="mt-3">
          <Button
            type="button"
            className="w-full sm:w-auto"
            disabled={action.busy}
            onClick={() => void action.run("accept", () => apiPost(`/api/shipments/${room.shipment.id}/quotes/${q.id}/accept`))}
          >
            {action.pending === "accept" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
            Accept this quote
          </Button>
          <ErrorLine message={action.error} />
        </div>
      ) : null}
    </Card>
  );
}

function QuoteForm() {
  const { room } = useRoom();
  const action = useAction();
  const [provider, setProvider] = useState("");
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("");
  // Lazy initializer: reading the clock once, not on every render.
  const [valid, setValid] = useState(() => new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10));
  const [note, setNote] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    void action
      .run("quote", () =>
        apiPost(`/api/shipments/${room.shipment.id}/quotes`, {
          provider: provider.trim() || room.me.name,
          amount: Number(amount.replace(/,/g, "")),
          currency: room.shipment.currency,
          transitDays: Number(days),
          validUntil: new Date(`${valid}T23:59:00`).toISOString(),
          note: note.trim() || null,
        }),
      )
      .then((ok) => {
        if (!ok) return;
        setAmount("");
        setDays("");
        setNote("");
      });
  }

  return (
    <Card>
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
        <Field label="Carrier / service">
          <Input value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="MSC, direct service" maxLength={80} />
        </Field>
        <Field label={`Price (${room.shipment.currency})`}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label="Transit days">
          <Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} required />
        </Field>
        <Field label="Valid until">
          <Input type="date" value={valid} onChange={(e) => setValid(e.target.value)} required />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Note (optional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Free time at destination, surcharges" />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={action.busy || !amount || !days}>
            {action.pending === "quote" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            Send quote
          </Button>
          <ErrorLine message={action.error} />
        </div>
      </form>
    </Card>
  );
}
