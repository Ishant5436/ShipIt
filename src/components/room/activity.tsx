"use client";

import { Bot } from "lucide-react";
import { EmptyState, Pill, SectionLabel } from "@/components/ui";
import { useRoom } from "./room-context";
import { Time, relTime } from "./time";

/** 07 / Activity: the audit trail, newest first. Summaries are written on the server, so no restricted values leak. */
export function Activity({ workspace = false }: { workspace?: boolean } = {}) {
  const { room, now } = useRoom();
  return (
    <div>
      {workspace ? null : <SectionLabel index="07">Activity</SectionLabel>}
      <div className={workspace ? undefined : "mt-4"}>
        {room.audit.length === 0 ? (
          <EmptyState title="Nothing has happened yet" />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-rose bg-paper">
            <ul className="divide-y divide-rose/60">
              {room.audit.map((e) => (
                <li key={e.id} className="flex min-w-0 gap-3 px-4 py-3">
                  <span
                    className={
                      e.actorType === "user"
                        ? "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-rose/60 text-xs font-semibold text-ink-2"
                        : "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink text-cream"
                    }
                    aria-hidden
                  >
                    {e.actorType === "user" ? e.actorName.charAt(0).toUpperCase() : <Bot className="h-3.5 w-3.5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm text-ink">
                      <span className="font-semibold">{e.actorName}</span>{" "}
                      {e.actorType === "agent" ? (
                        <Pill tone="ink" className="align-middle">
                          agent
                        </Pill>
                      ) : null}{" "}
                      {e.summary}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      <Time iso={e.at} /> ({relTime(e.at, now)})
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
