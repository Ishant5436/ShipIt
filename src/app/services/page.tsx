import { redirect } from "next/navigation";
import { AppBar, ButtonLink, Display } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { cols } from "@/lib/db";
import { MAX_BIDS, rankProviders, requestView } from "@/lib/services";
import { directory } from "@/server/services";
import { listShipmentsFor } from "../dashboard/data";
import { LiveRefresh } from "../dashboard/live-refresh";
import { Marketplace } from "./marketplace";

export default async function ServicesPage({ searchParams }: { searchParams: Promise<{ shipment?: string }> }) {
  const auth = await getSessionUser();
  if (!auth) redirect("/login");
  const { user, session } = auth;
  if (session.sid) redirect(`/s/${session.sid}`);
  const c = await cols();
  const [rows, requests, params] = await Promise.all([
    listShipmentsFor(user, session),
    c.requests.find({ $or: [{ requester: user._id }, { "bids.providerId": user._id }] }).sort({ createdAt: -1 }).toArray(),
    searchParams,
  ]);
  const lanes = rows.filter(r => r.shipment.status === "active" && (r.role === "exporter" || r.role === "admin"))
    .map(({ shipment: s }) => ({ id: s._id, code: s.code, origin: s.origin, destination: s.destination, mode: s.mode, cargo: s.cargo }));
  const lane = params.shipment === undefined ? lanes[0] : lanes.find(s => s.id === params.shipment);
  const ids = { $in: [...new Set(requests.map(r => r.shipmentId))] };
  const [providers, activeIds, pendingIds, acceptedIds] = await Promise.all([
    directory(lane?.id),
    c.shipments.distinct("_id", { _id: ids, status: "active" }),
    c.milestones.distinct("shipmentId", { shipmentId: ids, key: "booking_confirmed", status: "pending" }),
    c.quotes.distinct("shipmentId", { shipmentId: ids, status: "accepted" }),
  ]);
  const active = new Set(activeIds);
  const pricing = new Set(pendingIds);
  for (const id of acceptedIds) pricing.delete(id);
  const available = (r: typeof requests[number]) => active.has(r.shipmentId) && (r.service !== "freight" || pricing.has(r.shipmentId));
  // Partners each open request of mine can still invite, ranked for that request's shipment.
  const openOwn = requests.filter(r => r.requester === user._id && !r.winner && !r.cancelledAt && available(r) && r.bids.length < MAX_BIDS);
  const shipments = new Map((await c.shipments.find({ _id: { $in: [...new Set(openOwn.map(r => r.shipmentId))] } }).toArray()).map(s => [s._id, s]));
  const directories = new Map<string, Awaited<ReturnType<typeof directory>>>();
  const invitable = new Map<string, { id: string; org: string; verified: boolean }[]>();
  for (const r of openOwn) {
    const shipment = shipments.get(r.shipmentId);
    if (!shipment) continue;
    if (!directories.has(r.shipmentId)) directories.set(r.shipmentId, await directory(r.shipmentId));
    const invited = new Set(r.bids.map(b => b.providerId));
    invitable.set(r._id, rankProviders(directories.get(r.shipmentId)!, r.service, shipment)
      .filter(p => p._id !== user._id && !invited.has(p._id))
      .slice(0, MAX_BIDS - r.bids.length)
      .map(p => ({ id: p._id, org: p.org, verified: p.verified })));
  }
  return (
    <>
      <AppBar left={<ButtonLink variant="secondary" href="/dashboard">Dashboard</ButtonLink>} />
      <LiveRefresh />
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
        <Display>Service partners</Display>
        <Marketplace serverNow={new Date().toISOString()} key={lane?.id} role={user.role} org={user.org} userId={user._id} providers={providers}
          lanes={lanes} lane={lane} requests={requests.flatMap(r => {
            const view = requestView(r, user._id, !available(r));
            return view ? [{ ...view, invitable: invitable.get(r._id) ?? [] }] : [];
          })} />
      </main>
    </>
  );
}
