import Link from "next/link";
import { ArrowRight, Plane, Ship, TriangleAlert, Truck } from "lucide-react";
import { Pill, cx, fmtDate } from "@/components/ui";
import { MILESTONES } from "@/lib/types";
import type { ShipmentRow } from "./data";
import { MODE_LABEL, relativeTime } from "./format";
import { ShipmentOpenStatus } from "./shipment-open-status";

const MODE_ICON = { sea: Ship, air: Plane, road: Truck } as const;

const HEALTH = {
  green: { label: "On track", className: "border-[#287f8e33] bg-[#e6f1f2] text-[#1f6773]" },
  amber: { label: "At risk", className: "border-[#80501f33] bg-[#f6ecda] text-[#734100]" },
  red: { label: "Critical", className: "border-[#9a2f2b33] bg-[#f8e8e5] text-[#9a2f2b]" },
} as const;

/** The entire card opens the shipment's shared room. */
export function ShipmentCard({ row, now }: { row: ShipmentRow; now: Date }) {
  const shipment = row.shipment;
  const ModeIcon = MODE_ICON[shipment.mode];
  const health = HEALTH[shipment.health.band];
  const total = MILESTONES.length;
  const milestones = Array.from({ length: total }, (_, index) => row.milestones[index] === true);
  const done = milestones.filter(Boolean).length;
  const cutoffPassed = shipment.cutoff.getTime() < now.getTime();
  const showAction = shipment.health.band !== "green" && Boolean(shipment.health.suggestedAction);
  const titleId = `shipment-title-${shipment._id}`;
  const codeId = `shipment-code-${shipment._id}`;
  const openId = `shipment-open-${shipment._id}`;

  return (
    <Link
      href={`/s/${shipment._id}`}
      aria-labelledby={`${openId} ${titleId} ${codeId}`}
      className="shipit-shipment-link shipit-dashboard-glass flex h-full min-w-0 flex-col p-4 text-[#102f3d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#287f8e] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={codeId} className="font-mono text-[11px] font-medium tracking-wide text-[#50676f]">{shipment.code}</span>
        <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-semibold", health.className)}>
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {health.label}
          <span aria-hidden className="font-mono tabular-nums">{shipment.health.score}</span>
          <span className="sr-only">Health score {shipment.health.score} out of 100</span>
        </span>
      </div>

      <h3 id={titleId} className="mt-3 break-words font-display text-[1.6rem] leading-tight">{shipment.title}</h3>
      <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-[#50676f]">
        <span>{shipment.origin}</span>
        <ArrowRight aria-hidden className="size-3.5 shrink-0 text-[#287f8e]" />
        <span className="sr-only"> to </span>
        <span>{shipment.destination}</span>
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Pill tone="muted">
          <ModeIcon aria-hidden className="size-3" />
          {MODE_LABEL[shipment.mode]}
        </Pill>
        <Pill tone="muted">{shipment.incoterm}</Pill>
        {shipment.status === "closed" ? <Pill tone="ink">Closed</Pill> : null}
        {row.openIssues > 0 ? (
          <span className="rounded-full border border-[#9a2f2b33] bg-[#f8e8e5] px-2.5 py-0.5 text-[11px] font-semibold text-[#9a2f2b]">
            {row.openIssues} open {row.openIssues === 1 ? "issue" : "issues"}
          </span>
        ) : null}
      </div>

      <div className="mt-4 border-t border-[#ece5d8] pt-3">
        <p className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
          <span className="font-semibold">Milestones</span>
          <span className="text-[#50676f] tabular-nums">{done} of {total} complete</span>
        </p>
        <div aria-hidden className="mt-2 flex gap-1">
          {milestones.map((complete, index) => (
            <span key={index} className={cx("h-1.5 flex-1 rounded-full", complete ? "bg-[#287f8e]" : "bg-[#e9dfcc]")} />
          ))}
        </div>
        <p className="mt-2 break-words text-xs text-[#50676f]">
          {row.nextMilestone ? (
            <>
              Next <span className="font-semibold text-[#102f3d]">{row.nextMilestone}</span>
            </>
          ) : (
            "All milestones complete."
          )}
        </p>
      </div>

      <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs">
        <div>
          <dt className="text-[#50676f]">Cutoff</dt>
          <dd className="mt-1">
            <time dateTime={shipment.cutoff.toISOString()} className="font-semibold">{fmtDate(shipment.cutoff)}</time>
            {" "}
            <span className={cx("whitespace-nowrap", cutoffPassed ? "font-semibold text-[#9a2f2b]" : "text-[#50676f]")}>
              {relativeTime(shipment.cutoff, now)}
            </span>
          </dd>
        </div>
        {row.eta ? (
          <div>
            <dt className="text-[#50676f]">ETA (est.)</dt>
            <dd className="mt-1 font-semibold"><time dateTime={row.eta}>{fmtDate(row.eta, false)}</time></dd>
          </div>
        ) : null}
      </dl>

      {showAction ? (
        <div
          className={cx(
            "mt-4 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed",
            shipment.health.band === "red" ? "border-[#9a2f2b33] bg-[#f8e8e5] text-[#7a2723]" : "border-[#80501f33] bg-[#f6ecda] text-[#734100]",
          )}
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 break-words">{shipment.health.suggestedAction}</p>
        </div>
      ) : null}

      <div className="mt-auto pt-4">
        <span id={openId} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-[#102f3d] px-3.5 text-xs font-semibold text-[#e9dfcc]">
          Open shipment
          <ShipmentOpenStatus />
        </span>
      </div>
    </Link>
  );
}
