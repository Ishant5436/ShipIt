"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check, MapPin, Plane, Plus, Route, Ship, TrainFront, Truck, X } from "lucide-react";
import { Button, Card, Field, Input, Pill, Select, Textarea, cx } from "@/components/ui";
import {
  currentLegIndex, MAX_ROUTE_LEGS, TRACKING_EVENT_LABEL, TRACKING_STATUS_LABEL,
  TRANSPORT_LABEL, TRANSPORT_MODES, type TrackingEventInput, type TrackingPlanInput, type TransportMode,
} from "@/lib/tracking";
import { apiPost, apiPut } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time } from "./time";

const ICON = { road: Truck, sea: Ship, air: Plane, rail: TrainFront } as const;

export function ShipmentTrackingPanel() {
  const { room } = useRoom();
  const { tracking } = room;
  const [editing, setEditing] = useState(false);
  const active = tracking.legs[currentLegIndex(tracking.legs)];
  const completed = tracking.legs.filter((leg) => leg.status === "arrived").length;
  const latest = tracking.events.at(-1);
  const total = tracking.legs.length;

  return (
    <Card aria-label="Container tracking" className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <Route className="size-5 shrink-0 text-ok" aria-hidden /> Container tracking
          </h2>
          {tracking.reference ? <p className="mt-1 break-all font-mono text-xs text-muted">{tracking.reference}</p> : null}
        </div>
        {total > 0 ? <Pill tone={completed === total ? "green" : "muted"}>{completed === total ? "Delivered" : completed + " of " + total + " legs arrived"}</Pill> : null}
      </div>

      {latest ? (
        <div className="mt-4 min-w-0 rounded-xl border border-ok/25 bg-ok/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-2">
            <MapPin className="size-3.5 shrink-0 text-ok" aria-hidden /> Last reported location
          </p>
          <p className="mt-1 break-words text-base font-semibold text-ink">{latest.location}</p>
          <p className="mt-1 text-xs text-muted">{TRACKING_EVENT_LABEL[latest.kind]} · <Time iso={latest.reportedAt} /> · {latest.reportedBy}</p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">
          {total ? "Waiting for the first departure report." : "Plan the stops and transport modes from pickup to final delivery."}
        </p>
      )}

      {total ? (
        <ol aria-label="Transport legs" className="mt-4 space-y-2">
          {tracking.legs.map((leg, index) => {
            const TransportIcon = ICON[leg.mode];
            const current = active?.id === leg.id;
            return (
              <li key={leg.id} aria-current={current ? "step" : undefined} className={cx(
                "flex min-w-0 gap-2.5 rounded-xl border px-3 py-2.5",
                current ? "border-ok/30 bg-ok/5" : "border-rose bg-paper",
              )}>
                <TransportIcon className={cx("mt-0.5 size-4 shrink-0", leg.status === "arrived" ? "text-ok" : "text-muted")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm font-semibold text-ink">
                    <span className="min-w-0 break-words">{leg.from}</span>
                    <ArrowRight aria-label="to" className="size-3 shrink-0 text-muted" />
                    <span className="min-w-0 break-words">{leg.to}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted">Leg {index + 1} · {TRANSPORT_LABEL[leg.mode]} · {TRACKING_STATUS_LABEL[leg.status]}</p>
                </div>
                {leg.status === "arrived" ? <Check className="size-4 shrink-0 text-ok" aria-hidden /> : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      {active && active.status !== "arrived" && room.can.reportTracking && (
        <TrackingUpdate key={active.id + active.status} legId={active.id} status={active.status} />
      )}

      {room.can.planTracking ? (
        <div className="mt-4">
          <Button type="button" variant="secondary" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? "Close route editor" : total ? "Edit route" : "Plan route"}
          </Button>
          {editing ? <TrackingPlanForm onSaved={() => setEditing(false)} /> : null}
        </div>
      ) : null}

      {tracking.events.length ? (
        <details className="mt-4 rounded-xl border border-rose bg-paper px-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink">
            Tracking history ({tracking.events.length})
          </summary>
          <ol className="mb-3 max-h-72 divide-y divide-rose overflow-y-auto">
            {tracking.events.slice().reverse().map((event, index) => (
              <li key={event.reportedAt + event.legId + index} className="py-2 text-xs">
                <p className="break-words font-semibold text-ink">{TRACKING_EVENT_LABEL[event.kind]} · {event.location}</p>
                <p className="mt-0.5 text-muted"><Time iso={event.reportedAt} /> · {event.reportedBy}</p>
                {event.note ? <p className="mt-1 break-words text-ink-2">{event.note}</p> : null}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </Card>
  );
}

type DraftLeg = { row: number; mode: TransportMode; to: string };

function TrackingPlanForm({ onSaved }: { onSaved: () => void }) {
  const { room } = useRoom();
  const { shipment, tracking } = room;
  const [reference, setReference] = useState(tracking.reference);
  const [legs, setLegs] = useState<DraftLeg[]>(() => tracking.legs.length
    ? tracking.legs.map(({ mode, to }, row) => ({ row, mode, to }))
    : [{ row: 0, mode: shipment.mode, to: shipment.destination }]);
  const [revision] = useState(tracking.revision);
  const nextRow = useRef(legs.length);
  const locked = tracking.legs.filter(({ status }) => status !== "planned").length;
  const action = useAction();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: TrackingPlanInput = { revision, reference, legs: legs.map(({ mode, to }) => ({ mode, to })) };
    const ok = await action.run("plan", () => apiPut("/api/shipments/" + shipment.id + "/tracking", input));
    if (ok) onSaved();
  }

  function insert() {
    const row = nextRow.current++;
    setLegs((current) => {
      const last = current.at(-1)!;
      return [...current.slice(0, -1), { row, mode: last.mode, to: "" }, last];
    });
  }

  function change(row: number, patch: Partial<Omit<DraftLeg, "row">>) {
    setLegs((current) => current.map((leg) => leg.row === row ? { ...leg, ...patch } : leg));
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-xl border border-rose p-3">
      <Field label="Container or tracking reference">
        <Input value={reference} onChange={(event) => setReference(event.target.value)} maxLength={80} placeholder="e.g. TGHU 123456 7" />
      </Field>
      <ol className="space-y-2">
        {legs.map((leg, index) => {
          const started = index < locked;
          const last = index === legs.length - 1;
          const from = index === 0 ? shipment.origin : legs[index - 1].to;
          return (
            <li key={leg.row} className="space-y-2 rounded-lg border border-rose p-2.5">
              <p className="break-words text-xs font-medium text-muted">Leg {index + 1} · From {from || "previous stop"}</p>
              <div className="grid min-w-0 grid-cols-[minmax(5rem,0.7fr)_minmax(0,1.4fr)] gap-2">
                <Field label={"Mode for leg " + (index + 1)}>
                  <Select value={leg.mode} disabled={started} onChange={(event) => change(leg.row, { mode: event.target.value as TransportMode })}>
                    {TRANSPORT_MODES.map((mode) => <option key={mode} value={mode}>{TRANSPORT_LABEL[mode]}</option>)}
                  </Select>
                </Field>
                <Field label={last ? "Final destination" : "Transfer stop " + (index + 1)}>
                  <Input value={leg.to} readOnly={started || last} required minLength={2} maxLength={80}
                    onChange={(event) => change(leg.row, { to: event.target.value })} placeholder="City or terminal" />
                </Field>
              </div>
              {!started && !last ? (
                <button type="button" onClick={() => setLegs((items) => items.filter((item) => item.row !== leg.row))}
                  className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-brand">
                  <X className="size-3.5" aria-hidden /> Remove stop {index + 1}
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={insert} disabled={legs.length >= MAX_ROUTE_LEGS || locked === legs.length}>
          <Plus className="size-4" aria-hidden /> Add transfer stop
        </Button>
        <Button type="submit" disabled={action.busy}>{action.busy ? "Saving…" : "Save route"}</Button>
      </div>
      <ErrorLine message={action.error} />
    </form>
  );
}

function TrackingUpdate({ legId, status }: { legId: string; status: "planned" | "in_transit" }) {
  const { room } = useRoom();
  const action = useAction();

  async function report(details: Omit<TrackingEventInput, "revision" | "legId">) {
    return action.run(details.kind, () => apiPost("/api/shipments/" + room.shipment.id + "/tracking", {
      ...details, revision: room.tracking.revision, legId,
    }));
  }

  async function addCheckpoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const text = (key: string) => String(values.get(key) ?? "").trim();
    const lat = text("lat");
    const lon = text("lon");
    const ok = await report({
      kind: "checkpoint", location: text("location"), note: text("note"),
      ...(lat || lon ? { coordinates: { lat: lat === "" ? NaN : Number(lat), lon: lon === "" ? NaN : Number(lon) } } : {}),
    });
    if (ok) form.reset();
  }

  return (
    <div className="mt-4 space-y-2">
      {status === "planned" ? (
        <Button type="button" disabled={action.busy} onClick={() => void report({ kind: "departed" })}>
          {action.busy ? "Saving…" : "Record departure"}
        </Button>
      ) : (
        <>
          <form onSubmit={addCheckpoint} className="space-y-2">
            <Field label="Checkpoint location">
              <Input name="location" required minLength={2} maxLength={80} placeholder="City, station, terminal, or port" />
            </Field>
            <Field label="Checkpoint note (optional)">
              <Textarea name="note" rows={1} maxLength={240} />
            </Field>
            <details className="rounded-lg border border-rose px-2">
              <summary className="flex min-h-9 cursor-pointer items-center text-xs font-medium text-ink-2">Add map coordinates (optional)</summary>
              <div className="grid grid-cols-2 gap-2 pb-2">
                <Field label="Latitude"><Input name="lat" type="number" min={-90} max={90} step="any" /></Field>
                <Field label="Longitude"><Input name="lon" type="number" min={-180} max={180} step="any" /></Field>
              </div>
            </details>
            <Button type="submit" variant="secondary" disabled={action.busy}>{action.pending === "checkpoint" ? "Saving…" : "Log checkpoint"}</Button>
          </form>
          <Button type="button" disabled={action.busy} onClick={() => void report({ kind: "arrived" })}>
            {action.pending === "arrived" ? "Saving…" : "Record arrival"}
          </Button>
        </>
      )}
      <ErrorLine message={action.error} />
    </div>
  );
}
