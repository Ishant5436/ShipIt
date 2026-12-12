"use client";

import type { ReactNode } from "react";
import { ArrowRight, Lock, Plane, Ship, TriangleExclamationPoint, Truck } from "lucide-react";
import { Accent, Display, cx, fmtMoney } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import { useRoom } from "./room-context";
import { Time, relTime } from "./time";

/** Title with the destination as the serif italic accent. */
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

function Fact({ label, alert, children }: { label: string; alert?: boolean; children: ReactNode }) {
  return (
    <div className="shipit-room-fact min-w-0 px-4 py-3.5" data-alert={alert ? "true" : undefined}>
      <dt className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#9fd0d8]">{label}</dt>
      <dd className="mt-2 text-sm font-semibold text-[#faf8f3] sm:text-[15px]">{children}</dd>
    </div>
  );
}

function Restricted() {
  return (
    <span className="inline-flex items-center gap-1.5 font-normal text-[#e9dfcc]/80">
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
  const health = { green: "On track", amber: "At risk", red: "Critical" }[h.band];
  const healthTone = {
    green: "border-[#9fd0d8]/40 bg-[#9fd0d8]/15 text-[#bfe3e8]",
    amber: "border-[#f0c98a]/45 bg-[#f0c98a]/15 text-[#f5d9a8]",
    red: "border-[#f0a29c]/50 bg-[#9a2f2b]/40 text-[#f8c9c4]",
  }[h.band];
  const sub = "mt-1 block text-xs font-normal text-[#e9dfcc]/75";

  return (
    <section aria-labelledby="shipment-title" className="shipit-room-hero px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-9">
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-all font-mono text-xs tracking-[0.12em] text-[#e9dfcc]/85">{s.code}</span>
        <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold", healthTone)}>
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
          {health}
          <span className="font-mono tabular-nums opacity-80">{h.score}</span>
        </span>
        <span className="rounded-full bg-[#e9dfcc] px-2.5 py-0.5 text-[11px] font-semibold text-[#102f3d]">You: {ROLE_LABEL[room.role]}</span>
        {s.status === "closed" ? <span className="rounded-full border border-[#faf8f3]/30 px-2.5 py-0.5 text-[11px] font-semibold">Closed</span> : null}
      </div>

      <Display as="h1" className="mt-4 break-words text-[2.1rem]! leading-[1.04]! text-[#faf8f3]! sm:text-5xl! lg:text-[3.4rem]!">
        <span id="shipment-title">
          <TitleWithAccent title={s.title} destination={s.destination} />
        </span>
      </Display>

      <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-2 text-sm text-[#faf8f3]">
        <span className="break-words font-medium">{s.origin}</span>
        <ArrowRight className="h-4 w-4 shrink-0 text-[#79b8c2]" aria-label="to" />
        <span className="break-words font-medium">{s.destination}</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#faf8f3]/10 px-2.5 py-0.5 text-xs capitalize">
          <ModeIcon className="h-3.5 w-3.5" aria-hidden />
          {s.mode}
        </span>
        <span className="rounded-full bg-[#faf8f3]/10 px-2.5 py-0.5 text-xs">{s.incoterm}</span>
        {s.cargo ? <span className="break-words text-[#e9dfcc]/80">· {s.cargo}</span> : null}
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Fact label="ETD">
          <Time iso={s.etd} />
          <span className={sub}>{relTime(s.etd, now)}</span>
        </Fact>
        <Fact label="Cutoff" alert={cutoffClose}>
          <Time iso={s.cutoff} />
          <span className={cx(sub, cutoffClose && "font-semibold text-[#f8c9c4]!")}>{relTime(s.cutoff, now)}</span>
        </Fact>
        <Fact label="Invoice value">
          {!room.can.canSeeInvoice ? (
            <Restricted />
          ) : s.invoiceValue === null ? (
            <span className="font-normal text-[#e9dfcc]/80">Not set</span>
          ) : (
            <span className="font-mono text-lg">{fmtMoney(s.invoiceValue, s.currency)}</span>
          )}
        </Fact>
        <Fact label="Freight rate">
          {!room.can.canSeeFreight ? (
            <Restricted />
          ) : s.freightRate === null ? (
            <span className="font-normal text-[#e9dfcc]/80">Not set</span>
          ) : (
            <span className="font-mono text-lg">{fmtMoney(s.freightRate, s.currency)}</span>
          )}
        </Fact>
      </dl>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between text-xs text-[#e9dfcc]">
          <span>
            {done} of {total} milestones done
          </span>
          <span className="font-mono">{pct}%</span>
        </div>
        <div className="flex gap-1.5" role="progressbar" aria-label="Milestones" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          {room.milestones.map((m, i) => (
            <span key={i} className={cx("h-1.5 flex-1 rounded-full transition-colors", m.status === "done" ? "bg-[#9fd0d8]" : "bg-[#faf8f3]/16")} />
          ))}
        </div>
      </div>

      {h.reasons.length > 0 ? (
        <ul className="mt-5 space-y-1.5 text-sm text-[#e9dfcc]/90">
          {h.reasons.slice(0, 4).map((reason, i) => (
            <li key={`${i}-${reason}`} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#9fd0d8]" aria-hidden />
              <span className="min-w-0 break-words">{reason}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {h.suggestedAction ? (
        <div
          className={cx(
            "mt-4 flex gap-3 rounded-2xl border p-3.5 text-sm",
            attention
              ? h.band === "red"
                ? "border-[#f0a29c]/50 bg-[#9a2f2b]/35"
                : "border-[#f0c98a]/45 bg-[#f0c98a]/12"
              : "border-[#faf8f3]/20 bg-[#faf8f3]/8",
          )}
        >
          {attention ? (
            <TriangleExclamationPoint className={cx("mt-0.5 h-4 w-4 shrink-0", h.band === "red" ? "text-[#f8c9c4]" : "text-[#f5d9a8]")} aria-hidden />
          ) : null}
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#9fd0d8]">Suggested action</p>
            <p className="mt-1 break-words">{h.suggestedAction}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
