"use client";

import { useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { Button, Card, Input, Pill, SectionLabel, cx } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time, relTime } from "./time";

/** 01 / Timeline: the 8 milestones, with a big "Mark done" for the ones my role owns. */
export function Timeline({ workspace = false }: { workspace?: boolean } = {}) {
  const { room, now } = useRoom();
  const action = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteOpen, setNoteOpen] = useState<string | null>(null);

  const completed = room.milestones.filter(m => m.status === "done").length;
  const steps = room.milestones.map(m => {
    const pending = m.status === "pending";
    const lateTask = pending ? room.tasks.find(t => t.status === "open" && t.milestoneKey === m.key &&
      t.dueAt !== null && Date.parse(t.dueAt) < now) : undefined;
    const overdue = pending && ((m.dueAt !== null && Date.parse(m.dueAt) < now) || !!lateTask);
    return { milestone: m, lateTask, overdue };
  });
  const overdueCount = steps.filter(step => step.overdue).length;
  const nextKey = room.milestones.find((m) => m.status === "pending")?.key ?? null;
  const allowed = new Set(room.can.milestoneKeys);

  const markDone = async (key: string) => {
    const note = (notes[key] ?? "").trim();
    const ok = await action.run(key, () => apiPost(`/api/shipments/${room.shipment.id}/milestones/${key}`, note ? { note } : {}));
    if (ok) {
      setNotes((prev) => ({ ...prev, [key]: "" }));
      setNoteOpen(null);
    }
  };

  return (
    <div>
      {workspace ? null : <SectionLabel index="01">Timeline</SectionLabel>}
      <Card className={workspace ? "p-3 sm:p-3" : "mt-4 p-4 sm:p-5"}>
        {steps.length > 0 && <div className="mb-5 border-b border-rose pb-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Milestone progress</h3>
            <span className="text-xs tabular-nums">{completed} of {steps.length} complete</span>
          </div>
          <div className="flex gap-1 py-2">
            {steps.map(({ milestone: m, overdue }, i) => {
              const done = m.status === "done";
              const label = m.label + " · " + (done ? "Complete" : overdue ? "Overdue" : m.key === nextKey ? "Next" : "Pending");
              return <button key={m.key} type="button" title={label} aria-label={label}
                onClick={() => {
                  const row = document.getElementById("milestone-" + m.key);
                  row?.focus({ preventScroll: true });
                  row?.scrollIntoView({ block: "center" });
                }}
                className={cx("grid min-h-9 flex-1 place-items-center rounded-lg text-xs font-semibold hover:brightness-90",
                  done ? "bg-teal text-white" : overdue ? "bg-danger text-white" : m.key === nextKey ? "border-2 border-brand" : "bg-cream")}>
                {done ? <Check className="size-4" aria-hidden /> : i + 1}
              </button>;
            })}
          </div>
          <p className="text-xs text-muted">{overdueCount > 0 && <strong className="text-danger">{overdueCount} overdue · </strong>}
            Select a step to see its details.</p>
        </div>}
        <ol>
          {steps.map(({ milestone: m, overdue, lateTask }, i) => {
            const done = m.status === "done";
            const isNext = m.key === nextKey;
            const canMark = !done && allowed.has(m.key);
            const ownMilestone = m.ownerRole === room.role;
            const ownerNames = isNext ? room.members.filter((member) => member.role === m.ownerRole).map((member) => member.name) : [];
            const last = i === room.milestones.length - 1;
            const busy = action.pending === m.key;
            return (
              <li key={m.key} id={"milestone-" + m.key} tabIndex={-1} className={cx("relative flex gap-3 last:pb-0", workspace ? "pb-4" : "pb-6")}>
                {!last ? <span aria-hidden className={cx("absolute bottom-0 left-4 top-9 w-px -translate-x-1/2", done ? "bg-ok/50" : "bg-rose")} /> : null}
                <span
                  aria-hidden
                  className={cx(
                    "relative z-[1] mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border-2",
                    done ? "border-ok bg-ok text-white" : isNext ? "border-brand bg-paper" : "border-rose bg-paper",
                  )}
                >
                  {done ? <Check className="h-4 w-4" /> : isNext ? <span className="h-2.5 w-2.5 rounded-full bg-brand" /> : null}
                </span>
                <div className={cx("min-w-0 flex-1", isNext && "rounded-xl border border-ok/40 bg-cream/70 p-3 -mt-1")}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={cx("font-semibold text-ink", isNext ? "text-base" : "text-sm", !done && !isNext && "text-ink-2")}>{m.label}</span>
                    {isNext ? <Pill tone="brand">Next</Pill> : null}
                    <Pill tone="muted">{ROLE_LABEL[m.ownerRole]}</Pill>
                    {overdue ? <Pill tone="red">Overdue</Pill> : null}
                  </div>
                  {done ? (
                    <p className="mt-1 break-words text-xs text-muted">
                      Done <Time iso={m.doneAt} />
                      {m.doneByName ? ` by ${m.doneByName}` : ""}
                    </p>
                  ) : (
                    <p className={cx("mt-1 text-xs", overdue ? "font-medium text-danger" : "text-muted")}>
                      {isNext && ownMilestone ? "Waiting on you" : `Waiting on ${ROLE_LABEL[m.ownerRole]}`}
                      {ownerNames.length > 0 && !ownMilestone ? ` - ${ownerNames.join(", ")}` : null}
                      {m.dueAt ? (
                        <>
                          {" - due "}
                          <Time iso={m.dueAt} /> ({relTime(m.dueAt, now)})
                        </>
                      ) : null}
                    </p>
                  )}
                  {lateTask ? (
                    <p className="mt-1 break-words text-xs font-medium text-[#9a2f2b]">
                      Task overdue: {lateTask.title}
                      {lateTask.assigneeName ? ` (${lateTask.assigneeName})` : ""}, due <Time iso={lateTask.dueAt} /> ({relTime(lateTask.dueAt!, now)})
                    </p>
                  ) : null}
                  {m.note ? <p className="mt-1 break-words text-sm italic text-ink-2">&quot;{m.note}&quot;</p> : null}
                  {!done && !canMark && room.can.blockers[m.key] && (isNext || m.ownerRole === room.role) ? (
                    <p className="mt-1 text-xs font-medium text-warn">{room.can.blockers[m.key]}</p>
                  ) : null}

                  {canMark ? (
                    <div className="mt-3">
                      {noteOpen === m.key ? (
                        <Input
                          aria-label={`Note for ${m.label}`}
                          placeholder="Optional note, for example the vehicle number"
                          maxLength={500}
                          value={notes[m.key] ?? ""}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [m.key]: e.target.value }))}
                          className="mb-2"
                        />
                      ) : null}
                      <Button
                        type="button"
                        variant={ownMilestone ? "primary" : "secondary"}
                        className={ownMilestone ? "h-12 w-full text-base" : "w-full sm:w-auto"}
                        disabled={action.busy}
                        onClick={() => void markDone(m.key)}
                      >
                        {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                        {busy ? "Saving..." : ownMilestone ? "Mark done" : `Mark done for ${ROLE_LABEL[m.ownerRole]}`}
                      </Button>
                      {noteOpen !== m.key ? (
                        <button
                          type="button"
                          onClick={() => setNoteOpen(m.key)}
                          className="mt-1 inline-flex min-h-10 items-center text-sm text-ink-2 underline-offset-2 hover:text-brand hover:underline"
                        >
                          Add a note
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
        <ErrorLine message={action.error} />
      </Card>
    </div>
  );
}
