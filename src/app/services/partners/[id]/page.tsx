import { notFound, redirect } from "next/navigation";
import { BadgeCheck } from "lucide-react";
import { AppBar, ButtonLink, Card, CardTitle, Display, Pill } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { cols } from "@/lib/db";
import { listingStatus, serviceRole, services, type Service } from "@/lib/services";
import { ROLE_LABEL } from "@/lib/types";
import { VerificationButton } from "../../../admin/provider-reviews";

export const dynamic = "force-dynamic";
export const metadata = { title: "Service partner - ShipIt" };

/**
 * A listed partner's public profile for signed-in users. It shows the listing and
 * a track record as counts only: past routes, prices and shipments belong to the
 * exporters who requested them, so they never appear here.
 */
export default async function PartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await getSessionUser();
  if (!auth) redirect("/login");
  if (auth.session.sid) redirect(`/s/${auth.session.sid}`);
  const { id } = await params;
  const c = await cols();
  const partner = await c.providers.findOne({ _id: id });
  if (!partner) notFound();
  const service = (Object.keys(services) as Service[]).find(s => serviceRole[s] === partner.role)!;
  const [invited, answered, won] = await Promise.all([
    c.requests.countDocuments({ "bids.providerId": id }),
    c.requests.countDocuments({ bids: { $elemMatch: { providerId: id, status: { $in: ["quoted", "declined", "withdrawn"] } } } }),
    c.requests.countDocuments({ winner: id }),
  ]);
  const stats = [
    ["Requests received", invited],
    ["Response rate", invited ? `${Math.round((answered / invited) * 100)}%` : "None yet"],
    ["Jobs won", won],
  ] as const;

  return (
    <>
      <AppBar left={<ButtonLink variant="secondary" href="/services">Service partners</ButtonLink>} />
      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
        <div className="space-y-3">
          <Display>{partner.org}</Display>
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="muted">{ROLE_LABEL[partner.role]}</Pill>
            <Pill tone={partner.verified ? "green" : "amber"}>
              {partner.verified && <BadgeCheck className="size-4" />}{listingStatus(partner)}
            </Pill>
          </div>
        </div>
        <Card className="space-y-3 text-sm [overflow-wrap:anywhere]">
          <CardTitle>{services[service]}</CardTitle>
          <dl className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <dt className="font-semibold">Cities and ports</dt><dd>{partner.coverage}</dd>
            <dt className="font-semibold">Modes</dt><dd className="capitalize">{partner.modes.join(", ")}</dd>
            <dt className="font-semibold">Cargo and specialties</dt><dd>{partner.specialties}</dd>
          </dl>
          {auth.user.role === "admin" && <VerificationButton provider={partner} />}
        </Card>
        <Card className="grid grid-cols-3 gap-3" aria-label="Track record">
          {stats.map(([label, value]) => <div key={label} className="rounded-xl bg-cream p-3">
            <span className="block font-display text-2xl">{value}</span>
            <span className="text-sm text-muted">{label}</span>
          </div>)}
        </Card>
        <p className="text-sm text-muted">To work with {partner.org}, pick a shipment on the Services page and request a quote.</p>
      </main>
    </>
  );
}
