"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Plane, Ship, Truck } from "lucide-react";
import { ChatThread } from "@/components/room/chat";
import { RoomProvider } from "@/components/room/room-context";
import { useLiveRoom } from "@/components/room/use-live-room";
import type { RoomData } from "@/server/room";
import { WorkspaceTools, type WorkspaceTab } from "./workspace-tools";

const HEALTH_LABEL = { green: "On track", amber: "At risk", red: "Critical", closed: "Closed" } as const;
const TRANSPORT_ICON = { sea: Ship, air: Plane, road: Truck };

export function Conversation({ initial }: { initial: RoomData }) {
  const value = useLiveRoom(initial);
  const { shipment, members } = value.room;
  const [tool, setTool] = useState<WorkspaceTab>("overview");
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsId = useId();
  const toolsRef = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const health = shipment.status === "closed" ? "closed" : shipment.health.band;
  const TransportIcon = TRANSPORT_ICON[shipment.mode];

  function openTool(tab: WorkspaceTab, trigger: HTMLElement) {
    returnFocus.current = trigger;
    setTool(tab);
    setToolsOpen(true);
  }

  function closeTools() {
    setToolsOpen(false);
    returnFocus.current?.focus();
  }

  function openDocuments(trigger: HTMLButtonElement) {
    openTool("documents", trigger);
    const desktopTab = toolsRef.current?.querySelector<HTMLButtonElement>('[role="tab"][data-tool="documents"]');
    if (desktopTab?.getClientRects().length) desktopTab.focus();
    else toolsRef.current?.querySelector<HTMLButtonElement>('[data-tool-trigger="documents"]')?.focus();
  }

  return (
    <RoomProvider value={value}>
      <section aria-labelledby="conversation-title" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="shipit-chat-banner shrink-0">
          <div className="shipit-chat-arrival flex min-h-[3.5rem] items-center gap-3 px-4 py-2 sm:gap-4 sm:px-6 lg:min-h-[4.85rem] lg:py-3">
            <div className="shipit-chat-avatar shipit-chat-banner-avatar" aria-hidden>
              <TransportIcon className="size-5" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-x-2.5 gap-y-1 lg:flex-wrap">
                <h1 id="conversation-title" className="min-w-0 max-w-full truncate text-base leading-tight font-bold sm:text-lg">
                  {shipment.title}
                </h1>
                <span className="shipit-chat-health" data-health={health}>{HEALTH_LABEL[health]}</span>
              </div>
              <p className="shipit-chat-route mt-1 flex min-w-0 items-center gap-1.5 text-xs">
                <span className="truncate">{shipment.origin.replace(/\s*\([A-Z0-9]+\)$/, "")}</span>
                <ArrowRight aria-hidden className="size-3 shrink-0" />
                <span className="sr-only">to</span>
                <span className="truncate">{shipment.destination.replace(/\s*\([A-Z0-9]+\)$/, "")}</span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <div className="hidden text-right xl:block">
                <p className="font-mono text-[11px] font-semibold tracking-wide text-[#1f6773]">{shipment.code}</p>
                <p className="shipit-chat-route mt-0.5 text-[11px]">{members.length} {members.length === 1 ? "partner" : "partners"}</p>
              </div>
              <Link href={"/s/" + shipment.id} className="shipit-chat-details inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs font-semibold sm:px-4">
                <span className="hidden sm:inline">Shipment room</span>
                <span className="sm:hidden">Room</span>
                <ArrowUpRight aria-hidden className="size-3.5" />
              </Link>
            </div>
          </div>
        </header>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(21rem,40%)] xl:grid-cols-[minmax(0,1fr)_minmax(25rem,36%)]">
          <WorkspaceTools
            id={toolsId}
            asideRef={toolsRef}
            active={tool}
            expanded={toolsOpen}
            onChange={setTool}
            onOpen={openTool}
            onClose={closeTools}
          />
          <div className="shipit-chat-arrival flex min-h-0 min-w-0 flex-1 flex-col lg:col-start-1 lg:row-start-1">
            <ChatThread visible workspace onDocuments={openDocuments} />
          </div>
        </div>
      </section>
    </RoomProvider>
  );
}
