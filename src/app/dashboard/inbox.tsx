import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import type { InboxItem } from "@/server/inbox";
import { cx } from "@/components/ui";
import { ShipmentOpenStatus } from "./shipment-open-status";

/** Actionable work for the signed-in partner across their shipments. */
export function Inbox({ items }: { items: InboxItem[] }) {
  return (
    <section aria-labelledby="inbox-title" className="min-w-0">
      <h2 id="inbox-title" className="mb-4 font-display text-[2rem] leading-none tracking-[-0.015em] text-[#102f3d]">
        Your next <em className="text-[2.25rem] text-[#287f8e]">steps</em>
      </h2>
      {items.length === 0 ? (
        <div className="shipit-dashboard-glass flex items-start gap-3 p-5">
          <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-[#287f8e]" />
          <p className="text-sm leading-relaxed text-[#50676f]">
            Nothing waiting on you. The agents will flag anything that needs you here.
          </p>
        </div>
      ) : (
        <ul className="shipit-dashboard-glass divide-y divide-[#ece5d8] overflow-hidden">
          {items.map((action, index) => {
            const titleId = `inbox-action-title-${index}`;
            const codeId = `inbox-action-code-${index}`;
            const urgencyId = `inbox-action-urgency-${index}`;
            return (
              <li key={`${action.shipmentId}-${action.kind}-${action.ref ?? action.title}`}>
                <Link
                  href={`/s/${action.shipmentId}?section=${action.section}`}
                  aria-labelledby={`${titleId} ${codeId}`}
                  aria-describedby={action.urgent ? urgencyId : undefined}
                  className="shipit-shipment-link flex min-h-16 min-w-0 items-start gap-3 px-4 py-3.5 hover:bg-[#faf8f3] focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#287f8e]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span id={codeId} className="font-mono text-[11px] font-medium tracking-wide text-[#50676f]">{action.code}</span>
                      {action.urgent ? (
                        <span id={urgencyId} className="rounded-full border border-[#9a2f2b33] bg-[#f8e8e5] px-2 py-0.5 text-[11px] font-semibold text-[#9a2f2b]">Now</span>
                      ) : null}
                    </span>
                    <span id={titleId} className="mt-1 block break-words text-sm font-semibold text-[#102f3d]">{action.title}</span>
                    <span className="mt-0.5 block break-words text-xs leading-relaxed text-[#50676f]">{action.detail}</span>
                  </span>
                  <span
                    className={cx(
                      "grid size-8 shrink-0 place-items-center self-center rounded-full",
                      action.urgent ? "bg-[#102f3d] text-[#e9dfcc]" : "border border-[#e4dccb] text-[#102f3d]",
                    )}
                  >
                    <ShipmentOpenStatus />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
