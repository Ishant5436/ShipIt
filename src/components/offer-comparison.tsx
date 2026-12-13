"use client";

import { useState } from "react";
import { ArrowDownRight } from "lucide-react";
import { compareOffers, type Offer } from "@/lib/analytics";
import { cx } from "./ui";

/** A chart row links to the existing offer. Only the offer card can accept it. */
export function OfferComparison({ offers, historical = false }: { offers: Offer[]; historical?: boolean }) {
  const [metric, setMetric] = useState<"price" | "days">("price");
  if (offers.length < 2) return null;
  const times = offers.filter(o => o.transitDays != null && Number.isFinite(o.transitDays) && o.transitDays > 0).length;
  const active = times < 2 ? "price" : metric;
  const groups = compareOffers(offers, active);
  return (
    <section aria-label="Offer comparison" className="rounded-2xl border border-rose bg-paper p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-brand">{historical ? "Quoted offers" : "Compare live offers"}</h3>
        {times >= 2 && <div className="flex rounded-xl bg-cream p-1 text-xs font-semibold">
          {(["price", "days"] as const).map(key => <button type="button" key={key} aria-pressed={active === key}
            className="min-h-8 rounded-lg px-3 aria-pressed:bg-brand aria-pressed:text-white" onClick={() => setMetric(key)}>
            {key === "price" ? "Price" : "Transit time"}
          </button>)}
        </div>}
      </div>
      {groups.length > 1 && <p className="mt-2 text-xs text-muted">Each currency has its own scale. No conversion applied.</p>}
      {groups.map(({ unit, rows }) => <div key={unit} className="mt-2 space-y-1">
        {groups.length > 1 && <p className="text-xs font-semibold">{unit}</p>}
        {rows.map(row => <button type="button" key={row.id} className="group block w-full rounded-lg px-1 py-2 text-left hover:bg-cream/40"
          onClick={() => {
            const target = document.getElementById(row.id);
            target?.focus({ preventScroll: true });
            target?.scrollIntoView({ block: "center" });
          }}>
          <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm">
            <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{row.provider}</span>
            <span className="flex flex-wrap items-center gap-1.5 font-semibold tabular-nums">
              {row.best && <span className="text-xs text-[#1f6773]">{active === "price" ? "Lowest" : "Fastest"}</span>}
              {active === "price" ? unit + " " + row.value.toLocaleString("en-US", { maximumFractionDigits: 2 }) :
                row.value + (row.value === 1 ? " day" : " days")}
              <ArrowDownRight aria-hidden className="size-3.5 text-muted group-hover:text-brand" />
            </span>
          </span>
          <span aria-hidden className="mt-1.5 block h-2 rounded-full bg-cream">
            <span className={cx("block h-full rounded-full", row.best ? "bg-teal" : "bg-[#536b7c]")} style={{ width: row.width + "%" }} />
          </span>
        </button>)}
      </div>)}
      {active === "days" && times < offers.length && <p className="mt-2 text-xs text-muted">Only offers with a transit time are shown.</p>}
    </section>
  );
}
