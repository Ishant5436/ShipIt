"use client";

import Link from "next/link";
import { useId, useRef, type KeyboardEvent } from "react";
import { ArrowRight, ArrowUpRight, ClipboardList, Files, LayoutGrid, Route, Users } from "lucide-react";
import { AskBox } from "@/components/room/chat";
import { Documents } from "@/components/room/documents";
import { IssuesPanel } from "@/components/room/issues";
import { useRoom } from "@/components/room/room-context";
import { TasksPanel } from "@/components/room/tasks";
import { Timeline } from "@/components/room/timeline";
import { cx } from "@/components/ui";
import type { FlowSection } from "@/lib/flows";
import { ROLE_LABEL } from "@/lib/types";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "documents", label: "Documents", icon: Files },
  { id: "tasks", label: "Tasks", icon: ClipboardList },
  { id: "milestones", label: "Milestones", icon: Route },
] as const;

export type WorkspaceTab = (typeof TABS)[number]["id"];

const toolForSection: Partial<Record<FlowSection, WorkspaceTab>> = {
  timeline: "milestones",
  documents: "documents",
  tasks: "tasks",
};

export function WorkspaceTools({ active, onChange }: {
  active: WorkspaceTab;
  onChange: (tab: WorkspaceTab) => void;
}) {
  const { room } = useRoom();
  const id = useId();
  const buttons = useRef<Partial<Record<WorkspaceTab, HTMLButtonElement>>>({});
  const openTasks = room.tasks.filter((task) => task.status === "open").length;
  const documents = room.documents.length;
  const badges = {
    overview: null,
    documents: documents > 0 ? { number: documents, description: `${documents} document type${documents === 1 ? "" : "s"}` } : null,
    tasks: openTasks > 0 ? { number: openTasks, description: `${openTasks} open task${openTasks === 1 ? "" : "s"}` } : null,
    milestones: null,
  };

  function focusTab(tab: WorkspaceTab) {
    onChange(tab);
    buttons.current[tab]?.focus();
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, tab: WorkspaceTab) {
    const index = TABS.findIndex((item) => item.id === tab);
    let nextIndex: number;
    switch (event.key) {
      case "ArrowLeft":
        nextIndex = (index + TABS.length - 1) % TABS.length;
        break;
      case "ArrowRight":
        nextIndex = (index + 1) % TABS.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = TABS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    focusTab(TABS[nextIndex].id);
  }

  const panels = {
    overview: <WorkspaceOverview onSelect={focusTab} />,
    documents: <Documents workspace />,
    tasks: (
      <div className="space-y-6">
        <TasksPanel workspace />
        {room.issues.length > 0 ? <IssuesPanel /> : null}
      </div>
    ),
    milestones: <Timeline workspace />,
  };

  return (
    <aside className="flex min-h-0 min-w-0 flex-col border-t border-[#e2d7cc] bg-[#f4eee8] lg:border-t-0 lg:border-l" aria-label="Shipment tools">
      <div className="shrink-0 border-b border-[#e2d7cc] bg-[#faf7f3] px-3 pb-3 pt-3.5 sm:px-4">
        <h2 className="mb-2.5 px-1 font-display text-[1.45rem] leading-none text-[#121f2d]">Shipment tools</h2>
        <div role="tablist" aria-label="Shipment tools" className="grid grid-cols-4 gap-1 rounded-xl border border-[#e4d9cf] bg-[#f0e8e0] p-1">
          {TABS.map(({ id: tab, label, icon: Icon }) => {
            const selected = active === tab;
            const badge = badges[tab];

            return (
              <button
                key={tab}
                ref={(button) => {
                  if (button) buttons.current[tab] = button;
                  else delete buttons.current[tab];
                }}
                id={`${id}-tab-${tab}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${id}-panel-${tab}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onChange(tab)}
                onKeyDown={(event) => onTabKey(event, tab)}
                className={cx(
                  "shipit-tool-tab relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-transparent px-1 py-1.5 text-[11px] font-semibold leading-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#8d3a36] sm:text-xs",
                  selected ? "border-[#121f2d] bg-[#121f2d] text-[#fffaf7] shadow-sm focus-visible:outline-[#ffcab4]" : "text-[#5b4c44] hover:bg-[#faf7f3] hover:text-[#121f2d]",
                )}
              >
                <span aria-hidden="true" className="flex h-4 items-center gap-1">
                  <Icon className={cx("size-4", selected && "text-[#ffcab4]")} />
                  {badge ? (
                    <span className={cx(
                      "rounded-full px-1 text-[10px] leading-4 tabular-nums",
                      selected ? "bg-white/10 text-[#ffe0d3]" : "bg-[#e7d9cd] text-[#5b4c44]",
                    )}>
                      {badge.number}
                    </span>
                  ) : null}
                </span>
                <span>{label}</span>
                {badge ? <span className="sr-only">, {badge.description}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
      {TABS.map(({ id: tab }) => (
        <div
          key={tab}
          id={`${id}-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${tab}`}
          hidden={tab !== active}
          tabIndex={0}
          className="shipit-tool-panel min-h-0 flex-1 px-3 py-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#8d3a36] sm:px-4 lg:overflow-y-auto lg:overscroll-contain"
        >
          {panels[tab]}
        </div>
      ))}
    </aside>
  );
}

function WorkspaceOverview({ onSelect }: { onSelect: (tab: WorkspaceTab) => void }) {
  const { room } = useRoom();
  const { members, nextActions, shipment } = room;
  const action = nextActions[0];
  const actionTab = action ? toolForSection[action.section] : undefined;
  const actionable = action && action.kind !== "wait" && action.kind !== "done";

  return (
    <div className="space-y-3">
      {action ? (
        <section aria-label="Your next step" className="min-w-0 rounded-2xl border border-[#e8cdbf] bg-[#fff5ee] p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#872930]">
            <Route className="size-4 shrink-0" aria-hidden="true" />
            <h3>Your next step</h3>
          </div>
          {actionable && actionTab ? (
            <button type="button" onClick={() => onSelect(actionTab)} className="group flex min-h-8 items-center gap-1.5 text-left font-semibold text-ink underline-offset-4 hover:text-brand hover:underline">
              <span className="min-w-0 break-words">{action.title}</span>
              <ArrowRight className="size-4 shrink-0 text-brand" aria-hidden="true" />
            </button>
          ) : actionable ? (
            <Link href={`/s/${shipment.id}?section=${action.section}`} className="inline-flex min-h-8 items-center gap-1.5 font-semibold text-ink underline-offset-4 hover:text-brand hover:underline">
              <span className="min-w-0 break-words">{action.title}</span>
              <ArrowUpRight className="size-4 shrink-0 text-brand" aria-hidden="true" />
            </Link>
          ) : (
            <p className="break-words font-semibold text-ink">{action.title}</p>
          )}
          <p className="mt-1 break-words text-sm leading-relaxed text-muted">{action.detail}</p>
        </section>
      ) : null}

      <AskBox workspace />

      <section aria-label="Shipment partners" className="rounded-2xl border border-[#e4d9cf] bg-[#fffdfb] p-4">
        <div className="mb-3 flex items-center gap-2">
          <Users className="size-4 text-brand" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-ink">Shipment partners</h3>
        </div>
        {members.length > 0 ? (
          <ul className="grid gap-x-3 gap-y-2.5 min-[420px]:max-lg:grid-cols-2">
            {members.map((member) => (
              <li key={member.id} className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[#e4d9cf] bg-[#f4eee8] text-xs font-semibold text-[#304153]" aria-hidden="true">
                  {member.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("")}
                </span>
                <span className="min-w-0">
                  <span className="block break-words text-sm font-medium text-ink">{member.name}{member.you ? " (you)" : ""}</span>
                  <span className="block text-xs text-muted">{ROLE_LABEL[member.role]}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No shipment partners yet.</p>
        )}
      </section>
    </div>
  );
}
