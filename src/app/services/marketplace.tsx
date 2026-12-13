"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { OfferComparison } from "@/components/offer-comparison";
import { useNow } from "@/components/room/time";
import { BadgeCheck } from "lucide-react";
import { apiPost } from "@/components/room/api";
import { Button, ButtonLink, Card, CardTitle, Field, Input, Pill, Select } from "@/components/ui";
import Link from "next/link";
import { emptyDirectoryReason, finalBid, inboxCounts, inboxOrder, listingStatus, modeError, rankProviders, services, serviceRole, type Bid, type Service, type Provider, type Lane, type RequestView as BaseView } from "@/lib/services";
import { ROLE_LABEL, type Role } from "@/lib/types";
import { VerificationButton } from "../admin/provider-reviews";

type Route = Lane & { id: string; code: string };
type RequestView = BaseView & { invitable: { id: string; org: string; verified: boolean }[] };

const BID_LABEL: Record<Bid["status"], string> = { invited: "Awaiting quote", quoted: "Quoted", declined: "Declined", withdrawn: "Withdrawn" };

/** Shared by a first quote and a revision; a revision opens with the partner's current terms. */
function QuoteForm({ request, bid, busy, onSubmit }: {
  request: RequestView; bid?: Bid; busy: boolean; onSubmit: (data: Record<string, unknown>) => void;
}) {
  const freight = request.service === "freight";
  return <form className="grid gap-3" onSubmit={e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    onSubmit({
      id: request.id, amount: Number(data.get("amount")), note: data.get("note"),
      ...(freight ? { transitDays: Number(data.get("days")), validUntil: new Date(`${data.get("valid")}T23:59:59`).toISOString() } : {}),
    });
  }}>
    <Field label={`Quote (${request.currency})`}><Input name="amount" type="number" min="0.01" step="0.01" required defaultValue={bid?.amount} /></Field>
    {freight && <>
      <Field label="Transit days"><Input name="days" type="number" min="1" max="120" required defaultValue={bid?.transitDays} /></Field>
      <Field label="Valid until"><Input name="valid" type="date" required
        defaultValue={bid?.validUntil ? new Date(bid.validUntil).toISOString().slice(0, 10) : undefined} /></Field>
    </>}
    <Field label="Terms"><Input name="note" maxLength={500} defaultValue={bid?.note} /></Field>
    <Button disabled={busy}>{bid?.status === "quoted" ? "Update quote" : "Send quote"}</Button>
  </form>;
}
const serviceKeys = Object.keys(services) as Service[];

export function Marketplace({ serverNow, role, org, userId, providers, lanes, lane, requests }: {
  serverNow: string; role: Role; org: string; userId: string; providers: Provider[]; lanes: Route[]; lane?: Route; requests: RequestView[];
}) {
  const router = useRouter();
  const now = useNow(serverNow);
  const own = providers.find(p => p._id === userId);
  const myService = serviceKeys.find(key => serviceRole[key] === role);
  const [service, setService] = useState<Service>(myService ?? "freight");
  const [query, setQuery] = useState("");
  const [verified, setVerified] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const busy = saving || refreshing;
  const [listingError, setListingError] = useState("");
  const [notice, setNotice] = useState("");
  const [recommended, setRecommended] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [brief, setBrief] = useState("");
  const candidates = lane ? providers.filter(p => p._id !== userId) : providers;
  const shown = rankProviders(candidates, service, lane, { query, verified });
  const recipients = shown.filter(p => chosen.includes(p._id));
  const [revising, setRevising] = useState("");
  const [inviting, setInviting] = useState<Record<string, string[]>>({});
  const inbox = inboxCounts(requests, userId);
  const ordered = [...requests].sort((a, b) => inboxOrder(a, userId) - inboxOrder(b, userId));

  async function submit(action: string, data: Record<string, unknown> = {}) {
    setSaving(true);
    setListingError("");
    setNotice("");
    try {
      const result = await apiPost<{ message: string; recommended?: string }>("/api/services", { action, ...data });
      setNotice(result.message);
      if (result.recommended) {
        setRecommended(result.recommended);
      } else startTransition(() => router.refresh());
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Please retry.";
      if (action === "list" || action === "unlist") setListingError(message);
      else setNotice(message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {notice && <div role="status" className="sticky top-16 z-10 flex items-center justify-between gap-2 rounded-xl bg-brand px-4 py-3 text-sm text-ivory">
        {notice}<button className="underline" onClick={() => setNotice("")}>Dismiss</button>
      </div>}
      {role === "admin" && <ButtonLink href="/admin#provider-verification">Review all provider listings</ButtonLink>}
      {myService && <Card className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Your quote requests">
        {([["To quote", inbox.toQuote], ["Quoted, waiting", inbox.quoted], ["Won", inbox.won], ["Not selected", inbox.notSelected]] as const).map(([label, count]) =>
          <a key={label} href="#requests" className="rounded-xl bg-cream p-3">
            <span className="block font-display text-2xl">{count}</span><span className="text-sm text-muted">{label}</span>
          </a>)}
      </Card>}
      {myService && <Card id="my-listing" className="scroll-mt-20">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl">My listing</h2>
          <span aria-live="polite"><Pill tone={own?.verified ? "green" : own ? "amber" : "muted"}>
            {own?.verified && <BadgeCheck className="size-4" />}{own ? listingStatus(own) : "Not published"}
          </Pill></span>
        </div>
        <p className="break-words text-sm font-semibold">{org} · {ROLE_LABEL[role]}</p>
        <p className="mb-4 mt-1 text-sm text-muted">{own?.verified
          ? "Changing your details will remove the verified badge until an admin reviews the update."
          : own ? "Your listing is visible to signed-in users. Only an admin can grant the verified badge."
          : "Publish your services to signed-in users and submit them for admin review."}</p>
        <form key={own?.revision ?? own?._id ?? "new"} className="grid gap-4 md:grid-cols-2" onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const modes = data.getAll("modes") as Provider["modes"];
          const error = modeError(role, modes);
          if (error) {
            setNotice("");
            setListingError(error);
            return;
          }
          void submit("list", { coverage: data.get("coverage"), specialties: data.get("specialties"), modes });
        }}>
          <Field label="Cities and ports served"><Input name="coverage" required minLength={2} maxLength={200} defaultValue={own?.coverage} /></Field>
          <Field label="Cargo and specialties"><Input name="specialties" required minLength={2} maxLength={240} defaultValue={own?.specialties} /></Field>
          <fieldset className="flex flex-wrap gap-4"><legend className="text-sm font-semibold">Modes served · select at least one</legend>
            {(["sea", "air", "road"] as const).map(m => <label key={m} className="capitalize"><input type="checkbox" name="modes" value={m}
              defaultChecked={own ? own.modes.includes(m) : (role === "shipping_line" && m === "sea") || (role === "transporter" && m === "road")} /> {m}</label>)}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy}>{own ? "Update listing" : "Publish listing"}</Button>
            {own && <Button type="button" variant="secondary" disabled={busy} onClick={() => void submit("unlist")}>Remove listing</Button>}
          </div>
          {listingError && <p role="alert" className="text-sm text-danger md:col-span-2">{listingError}</p>}
        </form>
      </Card>}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="min-w-0 space-y-4">
          <CardTitle>Provider directory</CardTitle>
          {lanes.length ? <Field label="Shipment">
            <Select value={lane?.id ?? ""} onChange={e => router.push("/services?shipment=" + e.target.value)}>
              {!lane && <option value="" disabled>Shipment unavailable. Choose an active shipment.</option>}
              {lanes.map(s => <option key={s.id} value={s.id}>{s.code} · {s.origin} → {s.destination}</option>)}
            </Select>
          </Field> : role === "exporter" || role === "admin" ? <ButtonLink href="/shipments/new">Create a shipment to request quotes</ButtonLink> : null}
          <Field label="Service"><Select value={service} onChange={e => {
            setBrief(""); setService(e.target.value as Service); setChosen([]); setRecommended(""); setNotice(""); setQuery("");
          }}>
            {serviceKeys.map(s => <option key={s} value={s}>{services[s]}</option>)}
          </Select></Field>
          <Field label="Search providers"><Input placeholder="Company, port or specialty" value={query} maxLength={200} onChange={e => { setQuery(e.target.value); setChosen([]); setRecommended(""); setNotice(""); }} /></Field>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <label><input type="checkbox" checked={verified} onChange={e => { setVerified(e.target.checked); setChosen([]); setRecommended(""); setNotice(""); }} /> Verified only</label>
            {lane && shown.length > 0 && <Button variant="secondary" disabled={busy} onClick={() => void submit("match", { shipmentId: lane.id, service, verified, query, brief })}>Recommend a partner</Button>}
          </div>
          {!shown.length && <p className="rounded-xl bg-cream p-4 text-sm text-muted">
            {emptyDirectoryReason(candidates, service, lane) ?? "No listed partners match your search or the Verified only filter. Clear them to see everyone."}
            {myService === service && " Your own listing status is shown above."}
          </p>}
          {shown.map(p => <div key={p._id} className="space-y-2 rounded-xl border border-rose p-4 text-sm [overflow-wrap:anywhere]">
            <label className="flex flex-wrap items-center gap-2 font-semibold">
              {lane && <input type="checkbox" checked={chosen.includes(p._id)} onChange={e => setChosen(e.target.checked ? [...chosen, p._id] : chosen.filter(id => id !== p._id))} />}
              {p.coverage ? <Link href={`/services/partners/${p._id}`} className="underline-offset-2 hover:underline">{p.org}</Link> : p.org}
              {p._id === userId && <Pill tone="muted">Your listing</Pill>}
              {p.verified && <Pill tone="green"><BadgeCheck className="size-4" /> Verified</Pill>}
              {recommended === p._id && <Pill>Recommended</Pill>}
            </label>
            <p>{[p.coverage, p.modes.join(", "), p.specialties].filter(Boolean).join(" · ")}</p>
            {p.reasons.length > 0 && <p className="font-medium text-teal">Matches {p.reasons.join(", ")}</p>}
            {role === "admin" && p.coverage && <VerificationButton provider={p} />}
          </div>)}
          {lane && shown.length > 0 && <form className="space-y-3" onSubmit={async e => {
            e.preventDefault();
            if (await submit("request", { shipmentId: lane.id, service, verified, query, providers: recipients.map(p => p._id), brief })) {
              setBrief(""); setChosen([]);
            }
          }}>
            <Field label="Request details" hint="Recipients see the route, shipment code, currency and these details. Only the winner joins the room.">
              <textarea className="w-full rounded-xl border border-rose p-3" name="brief" value={brief} onChange={e => setBrief(e.target.value)} placeholder="Cargo, dates and service requirements" required minLength={3} maxLength={1000} />
            </Field>
            {recipients.length > 0 && <p className="text-sm break-words" aria-live="polite">
              Send {lane.code} to {recipients.map(p => p.org).join(", ")}
            </p>}
            <Button disabled={busy || !recipients.length || recipients.length > 10}>Request quotes ({recipients.length}/10)</Button>
          </form>}
        </Card>
        <section id="requests" className="min-w-0 space-y-4">
          <h2 className="font-display text-2xl">Service requests</h2>
          {!requests.length && <Card>Sent and received requests will appear here.</Card>}
          {ordered.map(r => {
            const picked = inviting[r.id] ?? [];
            const canInvite = r.owner && !r.winner && !r.cancelled && r.invitable.length > 0;
            return <Card key={r.id} className="space-y-3 text-sm [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{services[r.service]} · {r.code}</CardTitle>
              {r.cancelled && <Pill tone="muted">Cancelled</Pill>}
            </div>
            <p className="font-semibold">{r.route}</p><p>{r.brief}</p>
            {r.owner && <OfferComparison historical={r.closed} offers={r.bids.flatMap(b =>
              b.status === "quoted" && b.amount != null && (r.closed || !b.validUntil || b.validUntil.getTime() > now)
                ? [{ id: `bid-${r.id}-${b.providerId}`, provider: b.org, currency: r.currency, amount: b.amount, transitDays: b.transitDays }]
                : [])} />}
            {r.bids.map(b => {
              const expired = !!b.validUntil && b.validUntil.getTime() <= now;
              const mine = b.providerId === userId;
              return <div key={b.providerId} id={`bid-${r.id}-${b.providerId}`} tabIndex={-1} className="space-y-2 border-t border-rose pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{b.org}</strong>
                <Pill tone={b.providerId === r.winner ? "green" : "muted"}>{b.providerId === r.winner ? "Accepted" : r.cancelled ? "Cancelled" : r.closed && !finalBid(b) ? "Closed" : expired && b.status === "quoted" ? "Expired" : BID_LABEL[b.status]}</Pill>
              </div>
              {b.amount != null && b.status !== "withdrawn" && <p>{r.currency} {b.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}{b.note ? ` · ${b.note}` : ""}</p>}
              {b.transitDays && b.validUntil && b.status === "quoted" && <p>{b.transitDays} days transit · Valid until {b.validUntil.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" })} IST</p>}
              {!r.closed && r.owner && b.status === "quoted" && !expired && <Button disabled={busy} onClick={() => void submit("award", { id: r.id, providerId: b.providerId, amount: b.amount })}>Accept offer and add partner</Button>}
              {!r.closed && mine && b.status === "invited" && <>
                <QuoteForm request={r} busy={busy} onSubmit={data => void submit("quote", data)} />
                <Button type="button" disabled={busy} variant="secondary" onClick={() => void submit("decline", { id: r.id })}>Decline</Button>
              </>}
              {!r.closed && mine && b.status === "quoted" && (revising === r.id
                ? <>
                  <QuoteForm request={r} bid={b} busy={busy} onSubmit={async data => { if (await submit("quote", data)) setRevising(""); }} />
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => setRevising("")}>Keep current quote</Button>
                </>
                : <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => setRevising(r.id)}>Revise quote</Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => {
                    if (window.confirm("Withdraw this quote? You cannot quote again on this request.")) void submit("withdraw", { id: r.id });
                  }}>Withdraw quote</Button>
                </div>)}
            </div>;
            })}
            {canInvite && <fieldset className="space-y-2 border-t border-rose pt-3">
              <legend className="font-semibold">Invite more partners</legend>
              {r.invitable.map(p => <label key={p.id} className="flex items-center gap-2">
                <input type="checkbox" checked={picked.includes(p.id)}
                  onChange={e => setInviting({ ...inviting, [r.id]: e.target.checked ? [...picked, p.id] : picked.filter(id => id !== p.id) })} />
                {p.org}{p.verified && <BadgeCheck aria-label="Verified" className="size-4 text-teal" />}
              </label>)}
              <Button type="button" variant="secondary" disabled={busy || !picked.length} onClick={async () => {
                if (await submit("invite", { id: r.id, providers: picked })) setInviting({ ...inviting, [r.id]: [] });
              }}>Invite selected ({picked.length})</Button>
            </fieldset>}
            <div className="flex flex-wrap gap-2">
              {r.shipmentId && <ButtonLink href={`/s/${r.shipmentId}`} variant="secondary">Open shipment</ButtonLink>}
              {r.owner && !r.winner && !r.cancelled && <Button type="button" variant="secondary" disabled={busy} onClick={() => {
                if (window.confirm("Cancel this request? Partners who were invited will be told.")) void submit("cancel", { id: r.id });
              }}>Cancel request</Button>}
            </div>
          </Card>;
          })}
        </section>
      </div>
    </>
  );
}
