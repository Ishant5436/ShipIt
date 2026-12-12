"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, MessagesSquare, PanelRight } from "lucide-react";
import { ChatThread } from "@/components/room/chat";
import { RoomProvider } from "@/components/room/room-context";
import { useLiveRoom } from "@/components/room/use-live-room";
import { cx } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import type { RoomData } from "@/server/room";
import { WorkspaceTools, type WorkspaceTab } from "./workspace-tools";

const HEALTH_LABEL = { green: "On track", amber: "At risk", red: "Critical", closed: "Closed" } as const;

export function Conversation({ initial }: { initial: RoomData }) {
  const value = useLiveRoom(initial);
  const { shipment, role, members } = value.room;
  const [tool, setTool] = useState<WorkspaceTab>("overview");
  const [showTools, setShowTools] = useState(false);
  const health = shipment.status === "closed" ? "closed" : shipment.health.band;

  return (
    <RoomProvider value={value}>
      <section aria-labelledby="conversation-title" className="flex min-h-0 min-w-0 flex-1 flex-col bg-paper">
        <header className="shipit-chat-banner shrink-0 px-4 pt-4 sm:px-6 lg:px-7 lg:py-5">
          <div className="shipit-chat-arrival flex flex-wrap items-start justify-between gap-x-4 gap-y-2 lg:items-center">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-[11px] tracking-wider text-[#ffdbcb]">{shipment.code}</span>
                <span className="shipit-chat-health" data-health={health}>{HEALTH_LABEL[health]}</span>
              </div>
              <h1 id="conversation-title" className="break-words font-display text-[2.1rem] leading-none tracking-[-0.018em] md:text-[3rem]">
                {shipment.title}
              </h1>
              <p className="shipit-chat-route mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm">
                <span>{shipment.origin}</span>
                <ArrowRight aria-hidden className="size-3.5 text-[#ffcab4]" />
                <span className="sr-only">to</span>
                <span>{shipment.destination}</span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {members.length > 0 ? (
                <div className="hidden lg:block">
                  <p className="text-right text-xs font-semibold text-[#fff2eb]">{ROLE_LABEL[role]}</p>
                  <p className="shipit-chat-route mt-0.5 text-right text-xs">{members.length} {members.length === 1 ? "partner" : "partners"}</p>
                </div>
              ) : null}
              <Link
                href={`/s/${shipment.id}`}
                className="shipit-chat-details inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold sm:px-4"
              >
                <span className="hidden sm:inline">Full shipment</span>
                <span className="sm:hidden">Details</span>
                <ArrowUpRight aria-hidden className="size-3.5" />
              </Link>
            </div>
          </div>
          <div className="mt-3 flex gap-2 pb-3 lg:hidden">
            <button
              type="button"
              aria-pressed={!showTools}
              aria-controls="shipment-thread"
              onClick={() => setShowTools(false)}
              className="shipit-chat-mobile-mode inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold"
            >
              <MessagesSquare aria-hidden className="size-4" /> Chat
            </button>
            <button
              type="button"
              aria-pressed={showTools}
              aria-controls="conversation-tools"
              onClick={() => setShowTools(true)}
              className="shipit-chat-mobile-mode inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold"
            >
              <PanelRight aria-hidden className="size-4" /> Shipment tools
            </button>
          </div>
        </header>

        <div className="grid min-h-0 min-w-0 flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,34%)] xl:grid-cols-[minmax(0,1fr)_minmax(22rem,37%)]">
          <div id="shipment-thread" className={cx("min-h-0 min-w-0 flex-col lg:flex", showTools ? "hidden" : "flex")}>
            <div className="shipit-chat-arrival flex min-h-0 min-w-0 flex-1 flex-col">
              <ChatThread visible={!showTools} workspace />
            </div>
          </div>
          <div id="conversation-tools" className={cx("min-h-0 min-w-0 lg:flex [&>aside]:w-full", showTools ? "flex" : "hidden")}>
            <WorkspaceTools active={tool} onChange={setTool} />
          </div>
        </div>
      </section>
    </RoomProvider>
  );
}
