"use client";

import { useState } from "react";
import { ArrowRight, CircleAlert, CircleCheck, Files, ScanSearch, Users, X } from "lucide-react";
import { apiPost } from "@/components/room/api";
import { Button, ButtonLink, Pill, cx } from "@/components/ui";
import { ROLE_LABEL, type Role } from "@/lib/types";
import type { GuestChatData } from "@/server/guest-chat";

const tabs = [
  { label: "Documents", icon: Files },
  { label: "Checks", icon: ScanSearch },
  { label: "People", icon: Users },
] as const;

export function GuestTools({ data, refresh }: { data: GuestChatData; refresh: () => Promise<void> }) {
  const [tab, setTab] = useState<typeof tabs[number]["label"]>("Documents");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { checklist, checks } = data;

  const pending = checklist.filter(d => d.approval === "pending");
  const rejected = checklist.filter(d => d.approval === "rejected");
  const attention = [...rejected, ...pending];
  const flagged = checks.open > 0 || rejected.length > 0;

  async function requestAccess() {
    setBusy(true);
    setError("");
    try {
      await apiPost(`/api/shipments/${data.shipment.id}/guests`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not request access");
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside aria-label="Shipment summaries" className="shipit-tools flex min-h-0 min-w-0 shrink-0 flex-col lg:col-start-2 lg:row-start-1"
      onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}>
      <div className="shipit-tool-header shrink-0 p-2 lg:p-4">
        <h2 className="mb-3 hidden px-1 text-sm font-bold lg:block">Shipment summaries</h2>
        <div className="shipit-tool-tablist grid grid-cols-3 gap-1 rounded-xl p-1">
          {tabs.map(({ label, icon: Icon }) => (
            <button key={label} className="shipit-tool-tab flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg text-xs font-semibold"
              aria-pressed={tab === label} onClick={() => { setTab(label); setOpen(true); }}>
              <span className="flex items-center gap-1">
                <Icon className="size-4" aria-hidden />
                {label === "Checks" && checks.open > 0 && <span className="shipit-tool-badge rounded-full px-1 text-[11px]" data-alert="true">{checks.open}<span className="sr-only"> open issues</span></span>}
              </span>{label}
            </button>
          ))}
        </div>
      </div>
      <div className={cx("shipit-tool-content min-h-0 flex-1 flex-col", open ? "flex" : "hidden lg:flex")}>
        <div className="shipit-tool-mobile-heading flex items-center justify-between px-4 lg:hidden">
          <h2 className="font-semibold">{tab}</h2>
          <button className="grid size-11 place-items-center" aria-label="Close summary" onClick={() => setOpen(false)}><X className="size-4" /></button>
        </div>
        <section key={tab} aria-label={tab} className="shipit-tool-panel min-h-0 space-y-4 overflow-y-auto p-4 text-sm">
          {tab === "Documents" && (
            <div className="rounded-2xl border border-rose bg-paper p-4">
              <h3 className="font-semibold">Documents on file · {checklist.length}</h3>
              {!checklist.length && <p className="mt-2 text-muted">No documents uploaded yet.</p>}
              <ul className="divide-y divide-rose">
                {checklist.map(d => <li key={d.label} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span>{d.label} · v{d.version}</span>
                  <Pill tone={d.approval === "approved" ? "green" : d.approval === "rejected" ? "red" : "muted"}>
                    {d.approval === "pending" ? "Awaiting approval" : d.approval}
                  </Pill>
                </li>)}
              </ul>
            </div>
          )}
          {tab === "Checks" && (
            <div className="space-y-3">
              <div role="status" className={cx("rounded-2xl border p-4",
                flagged ? "border-[#f2c9c2] bg-[#fdf1ee] text-[#7a2723]" : "border-rose bg-paper text-ink")}>
                <h3 className="flex items-center gap-2 font-semibold">
                  {flagged ? <CircleAlert aria-hidden className="size-4" /> : <CircleCheck aria-hidden className="size-4 text-teal" />}
                  {checks.open ? `${checks.open} open ${checks.open === 1 ? "issue" : "issues"}` : "No open issues reported"}
                </h3>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-cream p-2.5"><dt>High priority</dt><dd className="mt-1 text-lg font-bold">{checks.high}</dd></div>
                  <div className="rounded-xl bg-cream p-2.5"><dt>Document mismatches</dt><dd className="mt-1 text-lg font-bold">{checks.mismatches}</dd></div>
                </dl>
                <p className="mt-3 text-xs text-muted">Reported issues only. Partners can review individual field comparisons.</p>
              </div>
              <button className="block w-full rounded-2xl border border-rose bg-paper p-4 text-left hover:border-teal" onClick={() => setTab("Documents")}>
                <span className="flex items-center justify-between gap-1 font-semibold">
                  {attention.length ? "Document review" : "Documents on file"}
                  <ArrowRight className="size-4" aria-hidden />
                </span>
                {attention.length ? attention.map(d => (
                  <span key={d.label} className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                    {d.label} <Pill tone={d.approval === "rejected" ? "red" : "amber"}>{d.approval === "rejected" ? "Rejected" : "Awaiting approval"}</Pill>
                  </span>
                )) : <span className="mt-1 block text-xs text-muted">{checklist.length} document types on file</span>}
              </button>
            </div>
          )}
          {tab === "People" && (
            <ul className="divide-y divide-rose rounded-2xl border border-rose bg-paper px-4">
              {data.people.map((person, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>{person.name}<span className="block text-xs text-muted">{person.org}</span></span>
                <Pill tone="muted">{ROLE_LABEL[person.role as Role] ?? "Guest"}</Pill>
              </li>)}
            </ul>
          )}
          <div className="space-y-3 rounded-2xl border border-rose bg-cream p-4">
            {data.access === "member" ? <ButtonLink href={`/s/${data.shipment.id}`}>Open partner workspace</ButtonLink> : <>
              <p>You joined with a room code. File previews, uploads and detailed checks require a partner role.</p>
              {data.accessRequested ? <p role="status" className="font-semibold">Waiting for the exporter to assign a role.</p> :
                <Button disabled={busy} onClick={() => void requestAccess()}>{busy ? "Requesting…" : "Request partner access"}</Button>}
              {error && <p role="alert" className="text-danger">{error}</p>}
            </>}
          </div>
        </section>
      </div>
    </aside>
  );
}
