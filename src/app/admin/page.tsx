import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppBar, Accent, Card, CardTitle, Display, Pill, SectionLabel, fmtDate } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { cols } from "@/lib/db";
import { ROLE_LABEL } from "@/lib/types";
import { UnlockButton } from "./unlock-button";
import { ProviderReviews } from "./provider-reviews";
import { NotificationBell } from "@/components/notification-bell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin - ShipIt", robots: { index: false } };

/**
 * Admin oversight (read-mostly): who can sign in, who is locked out, what is
 * failing. Admins act on shipments through the normal rooms.
 */
export default async function AdminPage() {
  const auth = await getSessionUser();
  if (!auth) redirect("/login");
  if (auth.user.role !== "admin" || auth.session.sid) notFound();

  const c = await cols();
  const now = new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [users, creds, failures, agentErrors, providers] = await Promise.all([
    c.users.find({}, { projection: { name: 1, email: 1, org: 1, role: 1 } }).sort({ role: 1, name: 1 }).toArray(),
    c.credentials.find({}, { projection: { lockedUntil: 1, failedCount: 1, lastLoginAt: 1 } }).toArray(),
    c.audit.find({ action: "auth.login.failure", at: { $gte: since } }).sort({ at: -1 }).limit(200).toArray(),
    c.audit.find({ action: "agent.error" }).sort({ at: -1 }).limit(15).toArray(),
    c.providers.find().sort({ verified: 1, revoked: 1, org: 1 }).toArray(),
  ]);
  const credBy = new Map(creds.map((x) => [x._id, x]));
  const locked = users.filter((u) => {
    const until = credBy.get(u._id)?.lockedUntil;
    return until && until > now;
  });
  const failByEmail = new Map<string, number>();
  for (const f of failures) {
    const email = typeof f.detail.email === "string" ? f.detail.email : "unknown";
    failByEmail.set(email, (failByEmail.get(email) ?? 0) + 1);
  }

  return (
    <>
      <AppBar
        left={
          <Link href="/dashboard" className="inline-flex min-h-10 items-center text-sm text-ink-2 hover:text-brand">
            Dashboard
          </Link>
        }
        right={
          <span className="flex items-center gap-1">
            <Pill tone="ink">Admin</Pill>
            <NotificationBell userId={auth.user._id} />
          </span>
        }
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <SectionLabel index="01">Oversight</SectionLabel>
        <Display className="mt-4">
          Keep every actor <Accent>moving.</Accent>
        </Display>
        <ProviderReviews providers={providers} />

        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          <Card>
            <CardTitle aside={<Pill tone={locked.length ? "red" : "muted"}>{locked.length}</Pill>}>Locked accounts</CardTitle>
            {locked.length === 0 ? (
              <p className="text-sm text-muted">Nobody is locked out.</p>
            ) : (
              <ul className="divide-y divide-rose/70">
                {locked.map((u) => (
                  <li key={u._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="min-w-0 text-sm">
                      <span className="font-medium text-ink">{u.name}</span>
                      <span className="block break-all text-xs text-muted">
                        {u.email} - until {fmtDate(credBy.get(u._id)?.lockedUntil)}
                      </span>
                    </span>
                    <UnlockButton userId={u._id} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle aside={<Pill tone={failures.length ? "amber" : "muted"}>{failures.length}</Pill>}>Sign-in failures, 24 h</CardTitle>
            {failByEmail.size === 0 ? (
              <p className="text-sm text-muted">No failed sign-ins.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {[...failByEmail.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 10)
                  .map(([email, n]) => (
                    <li key={email} className="flex justify-between gap-3">
                      <span className="min-w-0 break-all text-ink-2">{email}</span>
                      <span className="font-mono text-ink">{n}</span>
                    </li>
                  ))}
              </ul>
            )}
          </Card>

          <Card className="lg:col-span-2">
            <CardTitle aside={<Pill tone={agentErrors.length ? "amber" : "muted"}>{agentErrors.length}</Pill>}>Recent agent errors</CardTitle>
            {agentErrors.length === 0 ? (
              <p className="text-sm text-muted">The agents have not reported errors. When the AI model is unavailable they fall back to rules.</p>
            ) : (
              <ul className="divide-y divide-rose/70 text-sm">
                {agentErrors.map((e) => (
                  <li key={e._id} className="py-2">
                    <span className="font-medium text-ink">{e.actor.name}</span>
                    <span className="ml-2 text-xs text-muted">{fmtDate(e.at)}</span>
                    <span className="block break-words text-xs text-ink-2">{String(e.detail.message ?? e.detail.where ?? "")}</span>
                    {e.shipmentId ? (
                      <Link href={`/s/${e.shipmentId}`} className="text-xs text-teal hover:underline">
                        Open shipment
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="lg:col-span-2 overflow-x-auto">
            <CardTitle>People</CardTitle>
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-[11px] uppercase tracking-[0.14em] text-ink-2">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Name</th>
                  <th className="py-2 pr-3 font-semibold">Role</th>
                  <th className="py-2 pr-3 font-semibold">Password</th>
                  <th className="py-2 font-semibold">Last sign-in</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rose/70">
                {users.map((u) => {
                  const cred = credBy.get(u._id);
                  return (
                    <tr key={u._id}>
                      <td className="py-2 pr-3">
                        <span className="font-medium text-ink">{u.name}</span>
                        <span className="block text-xs text-muted">
                          {u.org} - {u.email}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-ink-2">{ROLE_LABEL[u.role]}</td>
                      <td className="py-2 pr-3">{cred ? <Pill tone="green">Set</Pill> : <Pill tone="muted">Magic link only</Pill>}</td>
                      <td className="py-2 text-ink-2">{cred?.lastLoginAt ? fmtDate(cred.lastLoginAt) : "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      </main>
    </>
  );
}
