"use client";

import Link from "next/link";
import { useRef, type KeyboardEvent, type RefObject } from "react";
import { ArrowRight, ArrowUpRight, ClipboardList, Files, LayoutGrid, Route, Users, X } from "lucide-react";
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

export function WorkspaceTools({ id, asideRef, active, expanded, onChange, onOpen, onClose }: {
  id: string;
  asideRef: RefObject<HTMLElement | null>;
  active: WorkspaceTab;
  expanded: boolean;
  onChange: (tab: WorkspaceTab) => void;
  onOpen: (tab: WorkspaceTab, trigger: HTMLButtonElement) => void;
  onClose: () => void;
}) {
  const { room } = useRoom();
  const closeButton = useRef<HTMLButtonElement>(null);
  const buttons = useRef<Partial<Record<WorkspaceTab, HTMLButtonElement>>>({});
  const openTasks = room.tasks.filter((task) => task.status === "open").length;
  const documents = room.documents.length;
  const completedMilestones = room.milestones.filter((milestone) => milestone.status === "done").length;
  const badges = {
    overview: null,
    documents: documents > 0 ? { number: documents, description: `${documents} document type${documents === 1 ? "" : "s"}` } : null,
    tasks: openTasks > 0 ? { number: openTasks, description: `${openTasks} open task${openTasks === 1 ? "" : "s"}` } : null,
    milestones: room.milestones.length > 0 ? {
      number: completedMilestones + "/" + room.milestones.length,
      description: completedMilestones + " of " + room.milestones.length + " complete",
    } : null,
  };

  function focusTab(tab: WorkspaceTab) {
    onChange(tab);
    const button = buttons.current[tab];
    if (button?.getClientRects().length) button.focus();
    else asideRef.current?.querySelector<HTMLButtonElement>('[data-tool-trigger="' + tab + '"]')?.focus();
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
    <aside
      ref={asideRef}
      aria-label="Shipment tools"
      className="shipit-tools relative flex min-h-0 min-w-0 shrink-0 flex-col lg:col-start-2 lg:row-start-1"
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded && closeButton.current?.getClientRects().length &&
            !event.currentTarget.querySelector("dialog[open]")) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="shipit-tool-mobile grid grid-cols-4 gap-1 px-3 py-1.5 lg:hidden" role="group" aria-label="Open a shipment tool">
        {TABS.map(({ id: tab, label, icon: Icon }) => (
          <button
            key={tab}
            type="button"
            data-tool-trigger={tab}
            aria-expanded={expanded && tab === active}
            aria-controls={id + "-panel-" + tab}
            onClick={(event) => {
              if (expanded && active === tab) onClose();
              else onOpen(tab, event.currentTarget);
            }}
            className="shipit-tool-shortcut flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1 text-[11px] font-semibold leading-tight sm:flex-row sm:gap-1.5 sm:text-xs"
          >
            <Icon className="size-[15px] shrink-0" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className="shipit-tool-header hidden shrink-0 px-3 pb-3 pt-4 lg:block xl:px-4">
        <h2 className="mb-3 px-1 text-sm font-bold tracking-tight text-[#193830]">Shipment tools</h2>
        <div role="tablist" aria-label="Shipment tools" className="shipit-tool-tablist grid grid-cols-4 gap-1 rounded-xl p-1">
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
                data-tool={tab}
                role="tab"
                aria-selected={selected}
                aria-controls={`${id}-panel-${tab}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onChange(tab)}
                onKeyDown={(event) => onTabKey(event, tab)}
                className="shipit-tool-tab relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1.5 text-[11px] font-semibold leading-none"
              >
                <span aria-hidden="true" className="flex h-4 items-center gap-1">
                  <Icon className="size-4" />
                  {badge ? <span className="shipit-tool-badge rounded-full px-1 text-[10px] leading-4 tabular-nums">{badge.number}</span> : null}
                </span>
                <span>{label}</span>
                {badge ? <span className="sr-only">, {badge.description}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
      <div className={cx(
        "shipit-tool-content min-h-0 min-w-0 flex-1 flex-col",
        expanded ? "flex" : "hidden lg:flex",
      )}>
        <div className="shipit-tool-mobile-heading flex items-center justify-between gap-2 px-4 lg:hidden">
          <h2 className="text-sm font-bold text-[#193830]">{TABS.find(({ id: tab }) => tab === active)?.label}</h2>
          <button
            ref={closeButton}
            type="button"
            aria-label="Close shipment tools"
            onClick={onClose}
            className="shipit-tool-shortcut grid size-11 place-items-center rounded-full"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {TABS.map(({ id: tab, label }) => (
          <div
            key={tab}
            id={id + "-panel-" + tab}
            role="tabpanel"
            aria-label={label}
            hidden={tab !== active}
            tabIndex={0}
            className="shipit-tool-panel min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4 sm:py-4"
          >
            {panels[tab]}
          </div>
        ))}
      </div>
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
        <section aria-label="Your next step" className="min-w-0 rounded-2xl border border-[#d4e3d7] bg-[#eaf4eb] p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#235748]">
            <Route className="size-4 shrink-0" aria-hidden="true" />
            <h3>Your next step</h3>
          </div>
          {actionable && actionTab ? (
            <button type="button" onClick={() => onSelect(actionTab)} className="group flex min-h-8 items-center gap-1.5 text-left font-semibold text-ink underline-offset-4 hover:text-[#235748] hover:underline">
              <span className="min-w-0 break-words">{action.title}</span>
              <ArrowRight className="size-4 shrink-0 text-[#235748]" aria-hidden="true" />
            </button>
          ) : actionable ? (
            <Link href={`/s/${shipment.id}?section=${action.section}`} className="inline-flex min-h-8 items-center gap-1.5 font-semibold text-ink underline-offset-4 hover:text-[#235748] hover:underline">
              <span className="min-w-0 break-words">{action.title}</span>
              <ArrowUpRight className="size-4 shrink-0 text-[#235748]" aria-hidden="true" />
            </Link>
          ) : (
            <p className="break-words font-semibold text-ink">{action.title}</p>
          )}
          <p className="mt-1 break-words text-sm leading-relaxed text-muted">{action.detail}</p>
        </section>
      ) : null}

      <AskBox workspace />

      <section aria-label="Shipment partners" className="rounded-2xl border border-[#dbe5d9] bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <Users className="size-4 text-[#235748]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-ink">Shipment partners</h3>
        </div>
        {members.length > 0 ? (
          <ul className="grid gap-x-3 gap-y-2.5 min-[420px]:max-lg:grid-cols-2">
            {members.map((member) => (
              <li key={member.id} className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[#d5e5d8] bg-[#eaf4eb] text-xs font-semibold text-[#235748]" aria-hidden="true">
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
