"use client";

import { useState, type ReactNode } from "react";
import { Pie, PieChart } from "recharts";
import { X } from "lucide-react";
import { cx } from "@/components/ui";
import { volumeSeries, type FleetItem, type Range } from "@/lib/analytics";

const bands = [
  { key: "green", name: "On track", fill: "#287f8e" },
  { key: "amber", name: "At risk", fill: "#ce872b" },
  { key: "red", name: "Critical", fill: "#b4463d" },
  { key: "closed", name: "Closed", fill: "#536178" },
] as const;
const periods = { "7d": "7 days", "6m": "6 months", "12m": "12 months" } as const;

type Props = {
  items: (FleetItem & { card: ReactNode })[];
  today: string;
  inbox: ReactNode;
  empty: ReactNode;
};

export function ShipmentInsights({ items, today, inbox, empty }: Props) {
  const [range, setRange] = useState<Range>("7d");
  const [status, setStatus] = useState<FleetItem["status"] | null>(null);
  const [period, setPeriod] = useState<string | null>(null);
  const series = volumeSeries(items, today, range);
  const current = series.find(s => s.key === period);
  const tallest = Math.max(1, ...series.map(s => s.count));
  const volume = series.reduce((n, s) => n + s.count, 0);
  const slices = bands.map(b => ({ ...b, count: items.filter(i => i.status === b.key).length }));
  const selected = slices.find(s => s.key === status);
  const visible = items.filter(i => (!status || i.status === status) && (!current || i.created.startsWith(current.key)));
  const toggle = (key: FleetItem["status"]) => setStatus(prev => prev === key ? null : key);
  const clear = () => { setStatus(null); setPeriod(null); };
  return (
    <>
      {items.length > 0 && <section aria-label="Shipment charts" className="mt-5 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)] xl:gap-9">
        <div className="shipit-dashboard-glass min-w-0 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl">Shipment health</h2>
            <span className="text-xs text-muted">All time</span>
          </div>
          <div className="mt-2 flex items-center justify-evenly gap-3 sm:gap-5">
            <div className="relative shrink-0" aria-hidden="true">
              <PieChart width={124} height={124} accessibilityLayer={false}>
                <Pie data={slices.filter(s => s.count).map(s => ({ ...s, fill: !status || s.key === status ? s.fill : "#dcd7ca" }))}
                  dataKey="count" nameKey="name" innerRadius={44} outerRadius={59} startAngle={90} endAngle={-270}
                  stroke="#faf8f3" strokeWidth={2} isAnimationActive={false} cursor="pointer"
                  onClick={slice => toggle(slice.payload.key)} />
              </PieChart>
              <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                <span className="font-display text-3xl tabular-nums">{selected?.count ?? items.length}</span>
                <span className="text-xs text-muted">{selected?.name ?? "Total"}</span>
              </div>
            </div>
            <div className="w-full min-w-0 max-w-64 space-y-0.5">
              {slices.map(s => (
                <button key={s.key} type="button" aria-pressed={s.key === status} disabled={!s.count && s.key !== status}
                  onClick={() => toggle(s.key)} aria-controls="dashboard-shipments"
                  className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-sm hover:bg-cream disabled:text-muted aria-pressed:bg-cream">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.fill }} />
                  {s.name}<strong className="ml-auto tabular-nums">{s.count}</strong>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="shipit-dashboard-glass flex min-w-0 flex-col p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl">Shipments created <span className="ml-1 text-teal">{volume}</span></h2>
            <select aria-label="Shipment creation period" value={range}
              onChange={e => { setRange(e.target.value as Range); setPeriod(null); }}
              className="min-h-9 rounded-xl border border-rose bg-paper px-2 text-sm font-medium">
              {Object.entries(periods).map(([value, label]) => <option key={value} value={value}>Last {label}</option>)}
            </select>
          </div>
          {volume ? <div key={range} className="mt-3 flex-1 overflow-x-auto" ref={showLatest}>
            <div className="relative flex h-full min-h-32" style={{ minWidth: series.length * (range === "7d" ? 37 : 34) }}>
              <div aria-hidden className="pointer-events-none absolute inset-x-0 inset-y-6 flex flex-col justify-between">
                {[0, 1, 2].map(i => <span key={i} className="border-t border-dashed border-rose/80 last:border-solid" />)}
              </div>
              {series.map(s => <button type="button" key={s.key} disabled={!s.count && current?.key !== s.key}
                aria-label={s.title + ", " + s.count + " created"} aria-pressed={current?.key === s.key}
                aria-controls="dashboard-shipments" title={s.title + " · " + s.count}
                onClick={() => setPeriod(current?.key === s.key ? null : s.key)}
                className="group relative flex min-w-0 flex-1 flex-col items-center rounded-lg pt-6 enabled:hover:bg-teal/5 focus-visible:-outline-offset-2">
                <span className="relative w-[55%] max-w-14 flex-1">
                  <span className={cx("absolute inset-x-0 bottom-0 rounded-t-md", !current || current.key === s.key ? "bg-teal group-hover:bg-brand" : "bg-seafoam")}
                    style={{ height: (100 * s.count / tallest) + "%" }}>
                    <span className="absolute inset-x-0 -top-6 text-sm font-semibold tabular-nums">{s.count}</span>
                  </span>
                </span>
                <span className="h-6 whitespace-nowrap pt-2 text-[11px] font-medium text-muted">{s.label}</span>
              </button>)}
            </div>
          </div> : <p className="my-auto py-6 text-sm text-muted">No shipments created during this period. Try a longer range.</p>}
          <p className="mt-2 text-xs text-muted">Select a date or health status to filter the shipment list. Dates in IST.</p>
        </div>
      </section>}
      <div className="mt-7 grid min-w-0 items-start gap-8 sm:mt-9 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)] xl:gap-9">
        {inbox}
        <section id="dashboard-shipments" className={cx("min-w-0 scroll-mt-20", (selected || current) && "order-first lg:order-none")} aria-labelledby="dashboard-shipments-title">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="dashboard-shipments-title" className="font-display text-[2rem] leading-none text-ink" aria-live="polite">
              {selected || current ? visible.length : "All"} <em className="text-[2.25rem] text-teal">{(selected || current) && visible.length === 1 ? "shipment" : "shipments"}</em>
            </h2>
            {(selected || current) && <button type="button" onClick={clear} className="flex min-h-10 items-center gap-2 rounded-full bg-paper px-3 text-sm">
              {[selected?.name, current?.title].filter(Boolean).join(" · ")} <X className="size-4" /><span className="sr-only">Clear filters</span>
            </button>}
          </div>
          {!items.length ? empty : !visible.length ? <p className="shipit-dashboard-glass p-5 text-sm">No shipments match these filters.</p> :
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {visible.map(i => <div className="min-w-0" key={i.id}>{i.card}</div>)}
            </div>}
        </section>
      </div>
    </>
  );
}

// On narrow screens, open the chart at the current month without moving the page.
function showLatest(chart: HTMLDivElement | null) {
  if (chart) chart.scrollLeft = chart.scrollWidth;
}
