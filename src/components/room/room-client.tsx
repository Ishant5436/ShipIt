"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";
import type { RoomData } from "@/server/room";
import { Activity } from "./activity";
import { Chat } from "./chat";
import { Documents } from "./documents";
import { RoomHeader } from "./header-card";
import { IssuesPanel } from "./issues";
import { NextStep } from "./next-step";
import { Quotes } from "./quotes";
import { RouteMap } from "./route-map";
import { Partners } from "./partners";
import { RoomProvider } from "./room-context";
import { SectionNav, type TabDef, type TabId } from "./section-nav";
import { TasksPanel } from "./tasks";
import { Timeline } from "./timeline";
import { useLiveRoom } from "./use-live-room";

/** The live shipment room with its timeline, documents, and partner actions. */
export function RoomClient({ initial, initialSection }: { initial: RoomData; initialSection?: TabId }) {
  const value = useLiveRoom(initial);
  const { room } = value;
  const [tab, setTab] = useState<TabId>(initialSection ?? "timeline");

  useEffect(() => {
    if (initialSection) document.getElementById(`panel-${initialSection}`)?.scrollIntoView({ block: "start" });
  }, [initialSection]);

  // On a phone, switching tabs while scrolled down should land at the top of the new section.
  const selectTab = useCallback((id: TabId) => {
    const nav = document.getElementById("room-tabs");
    const stuck = nav ? nav.getBoundingClientRect().top <= 57 : false;
    setTab(id);
    if (stuck) requestAnimationFrame(() => document.getElementById(`panel-${id}`)?.scrollIntoView({ block: "start" }));
  }, []);

  // From the "next step" card: open the section and always bring it into view.
  const goTo = useCallback((id: TabId) => {
    setTab(id);
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    requestAnimationFrame(() => document.getElementById(`panel-${id}`)?.scrollIntoView({ block: "start", behavior }));
  }, []);

  const openIssues = room.issues.filter((i) => i.status === "open");
  const openTasks = room.tasks.filter((t) => t.status === "open");
  const mismatches = openIssues.filter((i) => i.kind === "document_mismatch").length;
  const tabs: TabDef[] = [
    { id: "timeline", label: "Timeline" },
    { id: "documents", label: "Documents", badge: mismatches, alert: true },
    { id: "tasks", label: "Tasks", badge: openTasks.length + openIssues.length, alert: openIssues.length > 0 },
    { id: "chat", label: "Chat" },
    { id: "partners", label: "Partners" },
    // Quotes are freight prices (NFR-07): the tab exists only for roles that may see them.
    ...(room.can.canSeeQuotes
      ? [{ id: "quotes" as const, label: "Quotes", badge: room.quotes.filter((q) => q.status === "open" && !q.expired).length }]
      : []),
    { id: "activity", label: "Activity" },
  ];

  return (
    <RoomProvider value={value}>
      <main className="shipit-room-arrival mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pb-16 pt-5 sm:px-6 lg:pb-12">
        <NextStep onGo={goTo} />
        <RoomHeader />
        <RouteMap />
        <SectionNav tabs={tabs} active={tab} onChange={selectTab} />
        <div className="mt-5 grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
          <div className="min-w-0 space-y-8">
            <Panel id="timeline" active={tab}>
              <Timeline />
            </Panel>
            <Panel id="documents" active={tab}>
              <Documents />
            </Panel>
            <Panel id="tasks" active={tab}>
              <div className="space-y-8">
                <TasksPanel />
                <IssuesPanel />
              </div>
            </Panel>
          </div>
          <div className="min-w-0 space-y-8">
            <Panel id="chat" active={tab}>
              <Chat visible={tab === "chat"} />
            </Panel>
            <Panel id="partners" active={tab}>
              <Partners />
            </Panel>
            {room.can.canSeeQuotes ? (
              <Panel id="quotes" active={tab}>
                <Quotes />
              </Panel>
            ) : null}
            <Panel id="activity" active={tab}>
              <Activity />
            </Panel>
          </div>
        </div>
      </main>
    </RoomProvider>
  );
}

/** One section: the active one on phones, every one from lg up. */
function Panel({ id, active, children }: { id: TabId; active: TabId; children: ReactNode }) {
  return (
    <section
      id={`panel-${id}`}
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      className={cx("min-w-0 scroll-mt-28", active === id ? "block" : "hidden", "lg:block")}
    >
      {children}
    </section>
  );
}
