"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { OfferComparison } from "@/components/offer-comparison";
import { useNow } from "@/components/room/time";
import { BadgeCheck } from "lucide-react";
import { apiPost } from "@/components/room/api";
import { Button, ButtonLink, Card, CardTitle, Field, Input, Pill, Select } from "@/components/ui";
import { rankProviders, services, serviceRole, type Service, type Provider, type Lane, type requestView } from "@/lib/services";
import { ROLE_LABEL, type Role } from "@/lib/types";

type Route = Lane & { id: string; code: string };
type RequestView = NonNullable<ReturnType<typeof requestView>>;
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
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [recommended, setRecommended] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [brief, setBrief] = useState("");
  const shown = rankProviders(providers, service, lane, { query, verified });
  const recipients = shown.filter(p => chosen.includes(p._id));

  async function submit(action: string, data: Record<string, unknown> = {}) {
    setBusy(true);
    setNotice("");
    try {
      const result = await apiPost<{ message: string; recommended?: string }>("/api/services", { action, ...data });
      setNotice(result.message);
      if (result.recommended) {
        setRecommended(result.recommended);
      } else router.refresh();
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Please retry.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {notice && <div role="status" className="sticky top-2 z-10 flex items-center justify-between gap-2 rounded-xl bg-brand px-4 py-3 text-sm text-ivory">
        {notice}<button className="underline" onClick={() => setNotice("")}>Dismiss</button>
      </div>}
      {myService && <Card>
        <CardTitle>My listing · {ROLE_LABEL[role]}</CardTitle>
        <p className="mb-3 text-sm">Publish {org} to signed-in users. An admin reviews each new or changed listing.</p>
        <form className="grid gap-4 md:grid-cols-2" onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          void submit("list", { ...Object.fromEntries(data), modes: data.getAll("modes") });
        }}>
          <Field label="Cities and ports served"><Input name="coverage" required minLength={2} maxLength={200} defaultValue={own?.coverage} /></Field>
          <Field label="Cargo and specialties"><Input name="specialties" required minLength={2} maxLength={240} defaultValue={own?.specialties} /></Field>
          <fieldset className="flex flex-wrap gap-4"><legend className="text-sm font-semibold">Modes served</legend>
            {(["sea", "air", "road"] as const).map(m => <label key={m} className="capitalize"><input type="checkbox" name="modes" value={m} defaultChecked={own?.modes.includes(m)} /> {m}</label>)}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy}>{own ? "Update listing" : "Publish listing"}</Button>
            {own && <Button type="button" variant="secondary" disabled={busy} onClick={() => void submit("unlist")}>Remove listing</Button>}
          </div>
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
          {!shown.length && <p className="rounded-xl bg-cream p-4 text-sm text-muted">No matching providers. Try another service or invite partners from the shipment room.</p>}
          {shown.map(p => <div key={p._id} className="space-y-2 rounded-xl border border-rose p-4 text-sm [overflow-wrap:anywhere]">
            <label className="flex flex-wrap items-center gap-2 font-semibold">
              {lane && <input type="checkbox" checked={chosen.includes(p._id)} onChange={e => setChosen(e.target.checked ? [...chosen, p._id] : chosen.filter(id => id !== p._id))} />}
              {p.org}
              {p.verified && <Pill tone="green"><BadgeCheck className="size-4" /> Verified</Pill>}
              {recommended === p._id && <Pill>Recommended</Pill>}
            </label>
            <p>{[p.coverage, p.modes.join(", "), p.specialties].filter(Boolean).join(" · ")}</p>
            {p.reasons.length > 0 && <p className="font-medium text-teal">Matches {p.reasons.join(", ")}</p>}
            {role === "admin" && p.coverage && <Button disabled={busy} variant="secondary" onClick={() => void submit("verify", { providerId: p._id, verified: !p.verified })}>
              {p.verified ? "Revoke verification" : "Verify provider"}
            </Button>}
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
          {requests.map(r => <Card key={r.id} className="space-y-3 text-sm [overflow-wrap:anywhere]">
            <CardTitle>{services[r.service]} · {r.code}</CardTitle>
            <p className="font-semibold">{r.route}</p><p>{r.brief}</p>
            {r.owner && <OfferComparison historical={r.closed} offers={r.bids.flatMap(b =>
              b.status === "quoted" && b.amount != null && (r.closed || !b.validUntil || b.validUntil.getTime() > now)
                ? [{ id: `bid-${r.id}-${b.providerId}`, provider: b.org, currency: r.currency, amount: b.amount, transitDays: b.transitDays }]
                : [])} />}
            {r.bids.map(b => <div key={b.providerId} id={`bid-${r.id}-${b.providerId}`} tabIndex={-1} className="space-y-2 border-t border-rose pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{b.org}</strong>
                <Pill tone={b.providerId === r.winner ? "green" : "muted"}>{b.providerId === r.winner ? "Accepted" : r.closed ? "Closed" : b.validUntil && b.validUntil.getTime() <= now ? "Expired" : b.status}</Pill>
              </div>
              {b.amount != null && <p>{r.currency} {b.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} · {b.note}</p>}
              {b.transitDays && b.validUntil && <p>{b.transitDays} days transit · Valid until {b.validUntil.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" })} IST</p>}
              {!r.closed && r.owner && b.status === "quoted" && (!b.validUntil || b.validUntil.getTime() > now) && <Button disabled={busy} onClick={() => void submit("award", { id: r.id, providerId: b.providerId })}>Accept offer and add partner</Button>}
              {!r.closed && !r.owner && b.status === "invited" && <form className="grid gap-3" onSubmit={e => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                void submit("quote", {
                  id: r.id, amount: Number(data.get("amount")), note: data.get("note"),
                  ...(r.service === "freight" ? { transitDays: Number(data.get("days")),
                    validUntil: new Date(`${data.get("valid")}T23:59:59`).toISOString() } : {}),
                });
              }}>
                <Field label={`Quote (${r.currency})`}><Input name="amount" type="number" min="0.01" step="0.01" required /></Field>
                {r.service === "freight" && <>
                  <Field label="Transit days"><Input name="days" type="number" min="1" max="120" required /></Field>
                  <Field label="Valid until"><Input name="valid" type="date" required /></Field>
                </>}
                <Field label="Terms"><Input name="note" maxLength={500} /></Field>
                <div className="flex gap-2">
                  <Button disabled={busy}>Send quote</Button>
                  <Button type="button" disabled={busy} variant="secondary" onClick={() => void submit("decline", { id: r.id })}>Decline</Button>
                </div>
              </form>}
            </div>)}
            {r.shipmentId && <ButtonLink href={`/s/${r.shipmentId}`} variant="secondary">Open shipment</ButtonLink>}
          </Card>)}
        </section>
      </div>
    </>
  );
}
