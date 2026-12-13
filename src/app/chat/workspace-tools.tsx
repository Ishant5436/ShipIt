"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { ArrowRight, ArrowUpRight, Clock3, ClipboardList, Files, History, LayoutGrid, Route, ScanSearch, Users, X } from "lucide-react";
import { Activity } from "@/components/room/activity";
import { AskBox } from "@/components/room/chat";
import { Documents } from "@/components/room/documents";
import { IssuesPanel } from "@/components/room/issues";
import { MismatchChecker } from "@/components/room/mismatch-checker";
import { Partners } from "@/components/room/partners";
import { useRoom } from "@/components/room/room-context";
import { TasksPanel } from "@/components/room/tasks";
import { Timeline } from "@/components/room/timeline";
import { cx } from "@/components/ui";
import type { FlowSection } from "@/lib/flows";
import { ROLE_LABEL, type DocType } from "@/lib/types";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "milestones", label: "Timeline", icon: Route },
  { id: "documents", label: "Documents", icon: Files },
  { id: "checks", label: "Checks", icon: ScanSearch },
  { id: "tasks", label: "Tasks", icon: ClipboardList },
  { id: "partners", label: "Partners", icon: Users },
  { id: "activity", label: "Activity", icon: History },
] as const;

export type WorkspaceTab = (typeof TABS)[number]["id"];

const toolForSection: Partial<Record<FlowSection, WorkspaceTab>> = {
  timeline: "milestones",
  documents: "documents",
  tasks: "tasks",
  partners: "partners",
  activity: "activity",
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
  const { room, now } = useRoom();
  const [uploadType, setUploadType] = useState<DocType>(room.can.uploadTypes[0] ?? "other");
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (expanded && closeButton.current?.getClientRects().length) closeButton.current.focus();
  }, [expanded, active]);
  const buttons = useRef<Partial<Record<WorkspaceTab, HTMLButtonElement>>>({});
  const openTasks = room.tasks.filter((task) => task.status === "open").length;
  const documents = room.documents.length;
  const completedMilestones = room.milestones.filter((milestone) => milestone.status === "done").length;
  const openIssues = room.issues.filter((issue) => issue.status === "open").length;
  const overdueTasks = room.tasks.filter((task) => task.status === "open" && task.dueAt !== null && Date.parse(task.dueAt) < now).length;
  const badges: Record<WorkspaceTab, { number: number | string; description: string; alert?: boolean } | null> = {
    overview: null,
    activity: null,
    checks: openIssues > 0 ? { number: openIssues, description: `${openIssues} open issue${openIssues === 1 ? "" : "s"}`, alert: true } : null,
    documents: documents > 0 ? { number: documents, description: `${documents} document type${documents === 1 ? "" : "s"}` } : null,
    tasks: openTasks > 0 ? {
      number: openTasks,
      description: `${openTasks} open task${openTasks === 1 ? "" : "s"}${overdueTasks > 0 ? `, ${overdueTasks} overdue` : ""}`,
      alert: overdueTasks > 0,
    } : null,
    milestones: room.milestones.length > 0 ? {
      number: completedMilestones + "/" + room.milestones.length,
      description: completedMilestones + " of " + room.milestones.length + " complete",
    } : null,
    partners: room.members.length > 0 ? { number: room.members.length, description: room.members.length + " partners" } : null,
  };

  function focusTab(tab: WorkspaceTab) {
    onChange(tab);
    const button = buttons.current[tab];
    if (button?.getClientRects().length) button.focus();
    else closeButton.current?.focus();
  }

  function openDocument(docId?: string, type?: DocType) {
    if (type && !docId) setUploadType(type);
    focusTab("documents");
    requestAnimationFrame(() => {
      const panel = document.getElementById(id + "-panel-documents");
      const target = docId ? document.getElementById(`room-document-${docId}`) : type ? document.getElementById("room-document-file") : null;
      if (!panel || panel.hidden) return;
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "start" });
      } else panel.scrollTop = 0;
    });
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, tab: WorkspaceTab) {
    const index = TABS.findIndex((item) => item.id === tab);
    let nextIndex: number;
    switch (event.key) {
      case "ArrowUp":
        nextIndex = Math.max(0, index - 4);
        break;
      case "ArrowDown":
        nextIndex = Math.min(TABS.length - 1, index + 4);
        break;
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
    documents: <Documents workspace selection={{ defaultType: uploadType, setDefaultType: setUploadType }} />,
    checks: (
      <div className="space-y-6">
        {active === "checks" && <MismatchChecker onOpen={openDocument} />}
        <IssuesPanel />
      </div>
    ),
    tasks: <TasksPanel workspace />,
    milestones: <Timeline workspace />,
    partners: <Partners workspace />,
    activity: <Activity workspace />,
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
      <div className="shipit-tool-mobile flex gap-1.5 overflow-x-auto overscroll-x-contain px-3 py-1.5 [scrollbar-width:none] lg:hidden" role="group" aria-label="Open a shipment tool">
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
            className="shipit-tool-shortcut flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold leading-tight"
          >
            <Icon className="size-[15px] shrink-0" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className="shipit-tool-header hidden shrink-0 px-3 pb-3 pt-4 lg:block xl:px-4">
        <h2 className="mb-3 px-1 text-sm font-bold tracking-tight text-[#102f3d]">Shipment tools</h2>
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
                  {badge ? <span data-alert={badge.alert ? "true" : undefined} className="shipit-tool-badge rounded-full px-1 text-[11px] leading-4 tabular-nums">{badge.number}</span> : null}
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
          <h2 className="text-sm font-bold text-[#102f3d]">{TABS.find(({ id: tab }) => tab === active)?.label}</h2>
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
  const { room, now } = useRoom();
  const { nextActions, shipment } = room;
  const overdue = overdueItems(room, now);
  const done = room.milestones.filter((m) => m.status === "done").length;
  const openIssues = room.issues.filter((i) => i.status === "open");
  const action = nextActions[0];
  const actionTab = action ? toolForSection[action.section] : undefined;
  const actionable = action && action.kind !== "wait" && action.kind !== "done";

  return (
    <div className="space-y-3">
      {action ? (
        <section aria-label="Your next step" className="min-w-0 rounded-2xl border border-[#e9dfcc] bg-[#f3ede1] p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#1f6773]">
            <Route className="size-4 shrink-0" aria-hidden="true" />
            <h3>Your next step</h3>
          </div>
          {actionable && actionTab ? (
            <button type="button" onClick={() => onSelect(actionTab)} className="group flex min-h-8 items-center gap-1.5 text-left font-semibold text-ink underline-offset-4 hover:text-[#1f6773] hover:underline">
              <span className="min-w-0 break-words">{action.title}</span>
              <ArrowRight className="size-4 shrink-0 text-[#1f6773]" aria-hidden="true" />
            </button>
          ) : actionable ? (
            <Link href={`/s/${shipment.id}?section=${action.section}`} className="inline-flex min-h-8 items-center gap-1.5 font-semibold text-ink underline-offset-4 hover:text-[#1f6773] hover:underline">
              <span className="min-w-0 break-words">{action.title}</span>
              <ArrowUpRight className="size-4 shrink-0 text-[#1f6773]" aria-hidden="true" />
            </Link>
          ) : (
            <p className="break-words font-semibold text-ink">{action.title}</p>
          )}
          <p className="mt-1 break-words text-sm leading-relaxed text-muted">{action.detail}</p>
        </section>
      ) : null}

      <section aria-label="Shipment status" className="grid grid-cols-3 gap-2">
        <StatButton label="Milestones" value={`${done}/${room.milestones.length}`} onClick={() => onSelect("milestones")} />
        <StatButton label="Overdue" value={String(overdue.length)} alert={overdue.length > 0} onClick={() => onSelect(overdue.some((o) => o.kind === "task") ? "tasks" : "milestones")} />
        <StatButton label="Open issues" value={String(openIssues.length)} alert={openIssues.length > 0} onClick={() => onSelect("checks")} />
      </section>

      {overdue.length > 0 ? (
        <section aria-labelledby="overdue-title" className="rounded-2xl border border-[#f2c9c2] bg-[#fdf3f1] p-3.5">
          <h3 id="overdue-title" className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#8a2b26]">
            <Clock3 className="size-3.5" aria-hidden />
            Overdue
          </h3>
          <ul className="space-y-1.5">
            {overdue.map((item) => (
              <li key={item.kind + item.id}>
                <button type="button" onClick={() => onSelect(item.kind === "task" ? "tasks" : "milestones")} className="w-full rounded-lg bg-white/70 px-2.5 py-1.5 text-left text-xs hover:bg-white">
                  <span className="block font-semibold text-ink">{item.title}</span>
                  <span className="text-[#8a2b26]">{item.owner} - due {relTimeShort(item.dueAt, now)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <AskBox workspace />

    </div>
  );
}

type Overdue = { kind: "task" | "milestone"; id: string; title: string; owner: string; dueAt: string };

/** Open tasks and pending milestones whose due time has passed, oldest first. */
function overdueItems(room: ReturnType<typeof useRoom>["room"], now: number): Overdue[] {
  const items: Overdue[] = [];
  for (const m of room.milestones) {
    if (m.status === "done" || !m.dueAt || Date.parse(m.dueAt) >= now) continue;
    items.push({ kind: "milestone", id: m.key, title: m.label, owner: ROLE_LABEL[m.ownerRole], dueAt: m.dueAt });
  }
  for (const t of room.tasks) {
    if (t.status !== "open" || !t.dueAt || Date.parse(t.dueAt) >= now) continue;
    items.push({ kind: "task", id: t.id, title: t.title, owner: t.assigneeName ?? ROLE_LABEL[t.assigneeRole], dueAt: t.dueAt });
  }
  return items.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

function relTimeShort(iso: string, now: number) {
  const hours = Math.round((now - Date.parse(iso)) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function StatButton({ label, value, alert = false, onClick }: { label: string; value: string; alert?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "min-h-16 rounded-2xl border px-3 py-2 text-left motion-safe:transition-colors",
        alert ? "border-[#f2c9c2] bg-[#fdf3f1] hover:bg-[#fbe6e2]" : "border-[#e9dfcc] bg-white hover:bg-[#faf8f3]",
      )}
    >
      <span className={cx("block text-lg font-bold tabular-nums", alert ? "text-[#9a2f2b]" : "text-[#102f3d]")}>{value}</span>
      <span className="block text-[11px] font-medium text-muted">{label}</span>
    </button>
  );
}
