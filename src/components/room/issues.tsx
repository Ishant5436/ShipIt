"use client";

import { Bot, Check, LoaderCircle, X } from "lucide-react";
import { Button, EmptyState, Field, Input, Pill, SectionLabel, Select } from "@/components/ui";
import type { RoomIssue } from "@/server/room";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time, relTime } from "./time";

const SEVERITY_LABEL = { high: "High", medium: "Medium", low: "Low" } as const;
const SEVERITY_TONE = { high: "red", medium: "amber", low: "muted" } as const;

/** 04 / Issues: open issues with severity, and the exporter's approve or reject on agent proposals (AG-09). */
export function IssuesPanel() {
  const { room } = useRoom();
  const action = useAction();
  const open = room.issues.filter((i) => i.status === "open");
  const resolved = room.issues.filter((i) => i.status === "resolved");

  return (
    <div>
      <SectionLabel index="04">Issues</SectionLabel>
      <div className="mt-4 space-y-3">
        <details className="rounded-xl border border-rose bg-paper px-3">
          <summary className="cursor-pointer py-3 text-sm font-semibold text-brand">Report an issue</summary>
          <form className="grid gap-3 pb-3" onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const input = Object.fromEntries(new FormData(form));
            if (await action.run("report", () => apiPost(`/api/shipments/${room.shipment.id}/issues`, input))) {
              form.reset();
              form.closest("details")?.removeAttribute("open");
            }
          }}>
            <Field label="Issue"><Input name="title" minLength={3} maxLength={150} required /></Field>
            <Field label="Severity"><Select name="severity" defaultValue="medium">
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
            </Select></Field>
            <Field label="Details"><textarea className="w-full rounded-xl border border-rose p-2" name="detail" maxLength={1500} required /></Field>
            <Button disabled={action.busy}>Report to room</Button>
            <ErrorLine message={action.error} />
          </form>
        </details>
        {open.length === 0 ? (
          <EmptyState title="No open issues">No unresolved reports from partners or agents.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {open.map((i) => (
              <IssueRow key={i.id} issue={i} />
            ))}
          </ul>
        )}
        {resolved.length > 0 ? (
          <details>
            <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium text-ink-2 hover:text-brand">
              Resolved ({resolved.length})
            </summary>
            <ul className="mt-2 space-y-2">
              {resolved.map((i) => (
                <IssueRow key={i.id} issue={i} />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </div>
  );
}

function IssueRow({ issue: i }: { issue: RoomIssue }) {
  const { room, now } = useRoom();
  const action = useAction();
  const isOpen = i.status === "open";
  const pendingProposal = i.proposal !== null && i.proposal.status === "pending";
  const base = `/api/shipments/${room.shipment.id}/issues/${i.id}`;

  return (
    <li className={`min-w-0 rounded-2xl border bg-paper p-4 ${isOpen && i.severity === "high" ? "border-danger/60" : "border-rose"} ${isOpen ? "" : "opacity-70"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={SEVERITY_TONE[i.severity]}>{SEVERITY_LABEL[i.severity]}</Pill>
        {i.fromAgent ? (
          <Pill tone="ink">
            <Bot className="h-3 w-3" aria-hidden />
            AI agent
          </Pill>
        ) : null}
        <span className="text-xs text-muted">
          {i.sourceName}, {relTime(i.createdAt, now)}
        </span>
      </div>
      <p className="mt-2 break-words font-medium text-ink">{i.title}</p>
      {i.detail ? <p className="mt-1 break-words text-sm text-ink-2">{i.detail}</p> : null}

      {i.proposal ? (
        <div className="mt-3 rounded-xl border border-danger/40 bg-danger/5 p-3 text-sm">
          <p className="break-words text-ink">
            <span className="font-semibold">Agent proposes:</span> <span className="font-mono">{i.proposal.field}</span> {i.proposal.from}
            {" -> "}
            <span className="font-semibold">{i.proposal.to}</span>
          </p>
          {pendingProposal ? (
            room.can.canApprove ? (
              <div className="mt-3 flex gap-2">
                <Button
                  type="button"
                  className="flex-1"
                  disabled={action.busy}
                  onClick={() => void action.run("approve", () => apiPost(`${base}/decision`, { approve: true }))}
                >
                  {action.pending === "approve" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                  Approve
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  className="flex-1"
                  disabled={action.busy}
                  onClick={() => void action.run("reject", () => apiPost(`${base}/decision`, { approve: false }))}
                >
                  {action.pending === "reject" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
                  Reject
                </Button>
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted">Only the exporter can approve or reject this change.</p>
            )
          ) : (
            <p className="mt-2 text-xs text-muted">
              {i.proposal.status === "approved" ? "Approved" : "Rejected"}
              {i.proposal.decidedByName ? ` by ${i.proposal.decidedByName}` : ""}
            </p>
          )}
        </div>
      ) : null}

      {isOpen && i.needsAuditorRecheck ? (
        <p className="mt-2 text-xs text-muted">The Auditor closes this issue after the corrected document fields agree.</p>
      ) : null}
      {isOpen && !pendingProposal && !i.needsAuditorRecheck ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-3 w-full sm:w-auto"
          disabled={action.busy}
          onClick={() => void action.run("resolve", () => apiPost(base))}
        >
          {action.pending === "resolve" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
          Resolve
        </Button>
      ) : null}
      {!isOpen ? (
        <p className="mt-2 text-xs text-muted">
          Resolved{i.resolvedByName ? ` by ${i.resolvedByName}` : ""}
          {i.resolvedAt ? (
            <>
              {", "}
              <Time iso={i.resolvedAt} />
            </>
          ) : null}
        </p>
      ) : null}
      <ErrorLine message={action.error} />
    </li>
  );
}
