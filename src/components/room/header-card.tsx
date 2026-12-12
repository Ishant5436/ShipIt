"use client";

import type { ReactNode } from "react";
import { ArrowRight, Lock, Plane, Ship, TriangleExclamationPoint, Truck } from "lucide-react";
import { Accent, Card, Display, HealthBadge, Pill, Stripes, cx, fmtMoney } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import { useRoom } from "./room-context";
import { Time, relTime } from "./time";

/** Title with the destination in red italic: the deck's heading style. */
function TitleWithAccent({ title, destination }: { title: string; destination: string }) {
  const key = destination.split(",")[0]?.trim() ?? "";
  const at = key ? title.toLowerCase().indexOf(key.toLowerCase()) : -1;
  if (at >= 0) {
    return (
      <>
        {title.slice(0, at)}
        <Accent>{title.slice(at, at + key.length)}</Accent>
        {title.slice(at + key.length)}
      </>
    );
  }
  return (
    <>
      {title} <Accent>{key || destination}</Accent>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-2">{label}</dt>
      <dd className="mt-1 text-sm text-ink">{children}</dd>
    </div>
  );
}

function Restricted() {
  return (
    <span className="inline-flex items-center gap-1 text-muted">
      <Lock className="h-3.5 w-3.5" aria-hidden />
      Restricted
    </span>
  );
}

export function RoomHeader() {
  const { room, now } = useRoom();
  const s = room.shipment;
  const h = s.health;
  const done = room.milestones.filter((m) => m.status === "done").length;
  const total = room.milestones.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const ModeIcon = s.mode === "air" ? Plane : s.mode === "road" ? Truck : Ship;
  const cutoffClose = s.status === "active" && Date.parse(s.cutoff) - now < 24 * 60 * 60 * 1000;
  const attention = h.band !== "green";

  return (
    <Card className="relative overflow-hidden p-5 sm:p-7">
      <Stripes className="absolute -bottom-10 -left-10 h-40 w-40" />
      <div className="relative">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-all font-mono text-xs tracking-wider text-ink-2">{s.code}</span>
          <HealthBadge band={h.band} score={h.score} />
          <Pill tone="ink">You: {ROLE_LABEL[room.role]}</Pill>
          {s.status === "closed" ? <Pill tone="muted">Closed</Pill> : null}
        </div>

        <Display as="h1" className="mt-3 break-words text-3xl sm:text-4xl">
          <TitleWithAccent title={s.title} destination={s.destination} />
        </Display>

        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink-2">
          <span className="break-words">{s.origin}</span>
          <ArrowRight className="h-4 w-4 shrink-0 text-brand" aria-label="to" />
          <span className="break-words">{s.destination}</span>
          <span className="inline-flex items-center gap-1 capitalize text-muted">
            <ModeIcon className="h-4 w-4" aria-hidden />
            {s.mode}
          </span>
          <Pill tone="muted">{s.incoterm}</Pill>
        </div>
        {s.cargo ? <p className="mt-1 break-words text-sm text-muted">{s.cargo}</p> : null}

        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
          <Fact label="ETD">
            <Time iso={s.etd} />
            <span className="block text-xs text-muted">{relTime(s.etd, now)}</span>
          </Fact>
          <Fact label="Cutoff">
            <span className={cx(cutoffClose && "font-semibold text-brand")}>
              <Time iso={s.cutoff} />
            </span>
            <span className={cx("block text-xs", cutoffClose ? "font-medium text-brand" : "text-muted")}>{relTime(s.cutoff, now)}</span>
          </Fact>
          <Fact label="Invoice value">
            {!room.can.canSeeInvoice ? (
              <Restricted />
            ) : s.invoiceValue === null ? (
              <span className="text-muted">Not set</span>
            ) : (
              <span className="font-mono">{fmtMoney(s.invoiceValue, s.currency)}</span>
            )}
          </Fact>
          <Fact label="Freight rate">
            {!room.can.canSeeFreight ? (
              <Restricted />
            ) : s.freightRate === null ? (
              <span className="text-muted">Not set</span>
            ) : (
              <span className="font-mono">{fmtMoney(s.freightRate, s.currency)}</span>
            )}
          </Fact>
        </dl>

        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-xs text-ink-2">
            <span>
              {done} of {total} milestones done
            </span>
            <span className="font-mono">{pct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-rose/60" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {h.reasons.length > 0 ? (
          <ul className="mt-5 space-y-1.5 text-sm text-ink-2">
            {h.reasons.slice(0, 4).map((reason, i) => (
              <li key={`${i}-${reason}`} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted" aria-hidden />
                <span className="min-w-0 break-words">{reason}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {h.suggestedAction ? (
          <div
            className={cx(
              "mt-4 flex gap-3 rounded-xl border p-3 text-sm",
              attention
                ? h.band === "red"
                  ? "border-brand/50 bg-brand/5 text-ink"
                  : "border-warn/50 bg-warn/10 text-ink"
                : "border-rose bg-cream text-ink-2",
            )}
          >
            {attention ? (
              <TriangleExclamationPoint className={cx("mt-0.5 h-4 w-4 shrink-0", h.band === "red" ? "text-brand" : "text-warn")} aria-hidden />
            ) : null}
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em]">Suggested action</p>
              <p className="mt-0.5 break-words">{h.suggestedAction}</p>
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
