"use client";

import { cx } from "@/components/ui";

/**
 * Sticky tab bar for phones (imported by RoomClient). On desktop all sections
 * are shown stacked, so the bar is hidden from lg up. It scrolls sideways
 * inside itself and never widens the page.
 */
export type TabId = "timeline" | "documents" | "tasks" | "chat" | "partners" | "activity" | "quotes";

export type TabDef = { id: TabId; label: string; badge?: number; alert?: boolean };

export function SectionNav({ tabs, active, onChange }: { tabs: TabDef[]; active: TabId; onChange: (id: TabId) => void }) {
  return (
    <nav
      id="room-tabs"
      aria-label="Room sections"
      className="sticky top-14 z-10 -mx-4 mt-4 border-b border-rose/70 bg-cream/95 px-4 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
    >
      <div role="tablist" className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const selected = t.id === active;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              onClick={() => onChange(t.id)}
              className={cx(
                "relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors",
                selected ? "border-brand text-brand" : "border-transparent text-ink-2 hover:text-brand",
              )}
            >
              {t.label}
              {t.badge ? (
                <span
                  className={cx(
                    "min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5",
                    t.alert ? "bg-brand text-white" : "bg-rose/70 text-ink-2",
                  )}
                >
                  {t.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
