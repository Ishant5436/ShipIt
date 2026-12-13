"use client";

import { useState, type FormEvent } from "react";
import { Bell, Check, LoaderCircle, Plus } from "lucide-react";
import { Button, EmptyState, Field, Input, Pill, SectionLabel, Select, cx } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import type { RoomTask } from "@/server/room";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time, relTime } from "./time";

const ASSIGNABLE = ["exporter", "forwarder", "cha", "transporter", "shipping_line", "warehouse"] as const;

/** 03 / Tasks: open tasks first, with nudges and escalation shown, plus a small add form. */
export function TasksPanel({ workspace = false }: { workspace?: boolean } = {}) {
  const { room } = useRoom();
  const open = room.tasks.filter((t) => t.status === "open");
  const done = room.tasks.filter((t) => t.status === "done");

  return (
    <div>
      {workspace ? null : <SectionLabel index="03">Tasks</SectionLabel>}
      <div className={cx("space-y-3", !workspace && "mt-4")}>
        {workspace && room.shipment.status === "active" ? <AddTask workspace /> : null}
        {open.length === 0 ? (
          <EmptyState title="No open tasks">Everything assigned is done.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {open.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </ul>
        )}
        {workspace || room.shipment.status === "closed" ? null : <AddTask workspace={false} />}
        {done.length > 0 ? (
          <details>
            <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium text-ink-2 hover:text-brand">
              Completed ({done.length})
            </summary>
            <ul className="mt-2 space-y-2">
              {done.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </div>
  );
}

function TaskRow({ task: t }: { task: RoomTask }) {
  const { room, now } = useRoom();
  const action = useAction();
  const isOpen = t.status === "open";
  const overdue = isOpen && t.dueAt !== null && Date.parse(t.dueAt) < now;

  return (
    <li className={cx("min-w-0 rounded-2xl border border-rose bg-paper p-4", !isOpen && "opacity-70")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className={cx("min-w-0 flex-1 break-words font-medium text-ink", !isOpen && "line-through")}>{t.title}</p>
        {t.canComplete ? (
          <Button
            type="button"
            variant="secondary"
            disabled={action.busy}
            onClick={() => void action.run("complete", () => apiPost(`/api/shipments/${room.shipment.id}/tasks/${t.id}`))}
          >
            {action.busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
            Complete
          </Button>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
        <Pill tone="muted">{t.assigneeName ? `${t.assigneeName} - ${ROLE_LABEL[t.assigneeRole]}` : ROLE_LABEL[t.assigneeRole]}</Pill>
        {t.acknowledgedAt && <span>Acknowledged by {t.acknowledgedBy} <Time iso={t.acknowledgedAt} /></span>}
        {t.canAcknowledge && (
          <Button variant="secondary" disabled={action.busy}
            onClick={() => void action.run("ack", () => apiPost(`/api/shipments/${room.shipment.id}/tasks/${t.id}/acknowledge`))}>
            Acknowledge
          </Button>
        )}
        {isOpen && t.dueAt ? (
          <span className={cx(overdue ? "rounded-full bg-[#fde3df] px-2 py-0.5 font-semibold text-[#9a2f2b]" : "text-muted")}>
            {overdue ? "Overdue: " : "Due "}
            <Time iso={t.dueAt} /> ({relTime(t.dueAt, now)})
          </span>
        ) : null}
        {!isOpen && t.completedAt ? (
          <span className="text-muted">
            Done <Time iso={t.completedAt} />
          </span>
        ) : null}
        {isOpen && t.nudgeCount > 0 ? (
          <span className="inline-flex items-center gap-1 font-medium text-warn">
            <Bell className="h-3.5 w-3.5" aria-hidden />
            nudged {t.nudgeCount}x
          </span>
        ) : null}
        {isOpen && t.escalated ? <Pill tone="red">Escalated</Pill> : null}
      </div>
      <ErrorLine message={action.error} />
    </li>
  );
}

function AddTask({ workspace }: { workspace: boolean }) {
  const { room } = useRoom();
  const action = useAction();
  const [title, setTitle] = useState("");
  // Assign to a named partner in this room, or to whoever holds a role.
  const partners = room.members.filter((m) => (ASSIGNABLE as readonly string[]).includes(m.role));
  const [assignee, setAssignee] = useState<string>(() => {
    const transporter = partners.find((m) => m.role === "transporter");
    return transporter ? `user:${transporter.userId}` : "role:transporter";
  });
  const [due, setDue] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    // datetime-local has no zone: read it in the browser's zone and send an ISO instant.
    const dueAt = due && Number.isFinite(Date.parse(due)) ? new Date(due).toISOString() : undefined;
    const [kind, value] = assignee.split(":") as ["user" | "role", string];
    const member = kind === "user" ? partners.find((m) => m.userId === value) : undefined;
    const target = member
      ? { assigneeRole: member.role, assigneeId: member.userId }
      : { assigneeRole: value as (typeof ASSIGNABLE)[number] };
    const ok = await action.run("add", () =>
      apiPost(`/api/shipments/${room.shipment.id}/tasks`, { title: title.trim(), ...target, dueAt }),
    );
    if (ok) {
      setTitle("");
      setDue("");
    }
  };

  return (
    <details className={cx("rounded-2xl border bg-paper px-4", workspace ? "border-brand/25" : "border-dashed border-rose")}>
      <summary className={cx("flex min-h-12 cursor-pointer items-center gap-2 text-sm font-semibold hover:text-brand", workspace ? "text-brand" : "text-ink-2")}>
        <Plus className="h-4 w-4" aria-hidden />
        {workspace ? "Assign a task" : "Add a task"}
      </summary>
      <form onSubmit={(e) => void submit(e)} className={cx("grid grid-cols-1 gap-3 pb-4 [&>*]:min-w-0", !workspace && "sm:grid-cols-2")}>
        <div className={workspace ? undefined : "sm:col-span-2"}>
          <Field label="Task">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="What needs to happen?" required />
          </Field>
        </div>
        <Field label="Assign to">
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            {partners.length > 0 ? (
              <optgroup label="Partners in this shipment">
                {partners.map((m) => (
                  <option key={m.userId} value={`user:${m.userId}`}>
                    {m.name} - {ROLE_LABEL[m.role]}
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="Anyone with the role">
              {ASSIGNABLE.map((r) => (
                <option key={r} value={`role:${r}`}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </optgroup>
          </Select>
        </Field>
        <Field label="Due by (optional)">
          <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <div className={workspace ? undefined : "sm:col-span-2"}>
          <Button type="submit" disabled={action.busy || !title.trim()} className="w-full sm:w-auto">
            {action.busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
            {workspace ? "Assign task" : "Add task"}
          </Button>
          <ErrorLine message={action.error} />
        </div>
      </form>
    </details>
  );
}
