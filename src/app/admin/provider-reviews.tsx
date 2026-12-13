"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { apiPost, ApiError } from "@/components/room/api";
import { Button, Card, Field, Input, Pill, Select } from "@/components/ui";
import { listingStatus, type Provider } from "@/lib/services";
import { ROLE_LABEL } from "@/lib/types";

export function VerificationButton({ provider }: { provider: Provider }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState("");
  const refresh = () => startTransition(() => router.refresh());

  async function review() {
    setSaving(true);
    setError("");
    try {
      await apiPost("/api/services", {
        action: "verify", providerId: provider._id, revision: provider.revision, verified: !provider.verified,
      });
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update verification.");
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) refresh();
    } finally {
      setSaving(false);
    }
  }

  return <div className="space-y-1">
    <Button type="button" variant={provider.verified ? "secondary" : "primary"}
      disabled={saving || refreshing} onClick={() => void review()}>
      {saving || refreshing ? "Updating…" : provider.verified ? "Revoke verification" : "Verify provider"}
      <span className="sr-only"> for {provider.org}</span>
    </Button>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
  </div>;
}

export function ProviderReviews({ providers }: { providers: Provider[] }) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All listings");
  const pending = providers.filter(p => listingStatus(p) === "Pending review").length;
  const results = providers.filter(p => (filter === "All listings" || listingStatus(p) === filter) &&
    [p.org, ROLE_LABEL[p.role], p.coverage, p.specialties].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  return <Card id="provider-verification" className="mt-6 scroll-mt-20">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-2xl">Provider verification</h2>
      <div className="flex items-center gap-2">
        <span aria-live="polite"><Pill tone={pending ? "amber" : "green"}>{pending} pending review</Pill></span>
        <Button type="button" variant="secondary" disabled={refreshing} onClick={() => startTransition(() => router.refresh())}>
          {refreshing ? "Refreshing…" : "Refresh listings"}
        </Button>
      </div>
    </div>
    <p className="mt-1 text-sm text-muted">Review published listings across all services and shipment routes. Confirm the company and services before verifying.</p>
    <div className="my-4 grid gap-3 sm:grid-cols-[1fr_14rem]">
      <Field label="Search listings"><Input type="search" placeholder="Company, role, port or specialty"
        value={query} onChange={e => setQuery(e.target.value)} /></Field>
      <Field label="Verification status"><Select value={filter} onChange={e => setFilter(e.target.value)}>
        {["All listings", "Pending review", "Verified", "Verification revoked"].map(s => <option key={s}>{s}</option>)}
      </Select></Field>
    </div>
    {!results.length && <p className="text-sm text-muted">{providers.length ? "No listings match these filters." : "No providers have published a listing yet."}</p>}
    <ul className="divide-y divide-rose">
      {results.map(p => <li key={p._id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
        <div className="min-w-0 flex-1 basis-64 space-y-1 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{p.org}</strong><Pill tone={p.verified ? "green" : p.revoked ? "muted" : "amber"}>{listingStatus(p)}</Pill>
          </div>
          <p>{ROLE_LABEL[p.role]} · {p.modes.join(", ")}</p>
          <p className="text-ink-2">{p.coverage} · {p.specialties}</p>
        </div>
        <VerificationButton provider={p} />
      </li>)}
    </ul>
  </Card>;
}
