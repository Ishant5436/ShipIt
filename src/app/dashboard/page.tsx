import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowDown, CircleAlert, Container, MessagesSquare, Plus, TriangleAlert, type LucideIcon } from "lucide-react";
import { NotificationBell } from "@/components/notification-bell";
import { EmptyState, Logo, Pill, cx } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { inboxFor } from "@/server/inbox";
import { listShipmentsFor } from "./data";
import { ROLE_SHORT, greeting } from "./format";
import { Inbox } from "./inbox";
import { LiveRefresh } from "./live-refresh";
import { ShipmentCard } from "./shipment-card";
import { SignOutButton } from "./sign-out-button";
import { brandFonts } from "@/components/brand-fonts";
import "./dashboard.css";

export const metadata: Metadata = { title: "Dashboard - ShipIt" };

function Shell({ controls, children }: { controls?: ReactNode; children: ReactNode }) {
  return (
    <div className={`shipit-dashboard ${brandFonts}`}>
      <header className="shipit-dashboard-bar sticky top-0 z-20 border-b">
        <div className="mx-auto flex min-h-16 w-full max-w-[100rem] items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-4">
            <Link href="/dashboard" aria-label="ShipIt dashboard" className="inline-flex min-h-11 shrink-0 items-center gap-2.5 sm:gap-3">
              <Logo />
            </Link>
            <span className="hidden border-l border-[#e4dccb] pl-4 text-sm font-medium text-[#50676f] md:inline">Dashboard</span>
          </div>
          {controls ? (
            <div className="shipit-dashboard-bar-controls flex min-w-0 shrink-0 items-center gap-2">{controls}</div>
          ) : null}
        </div>
      </header>
      <main className="mx-auto w-full max-w-[100rem] flex-1 px-3 py-4 sm:px-6 sm:py-6 lg:px-8 lg:pb-12">{children}</main>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <Shell>
          <p role="status" className="shipit-dashboard-glass px-4 py-5 text-sm text-ink-2">Loading your shipments...</p>
        </Shell>
      }
    >
      <DashboardBody />
    </Suspense>
  );
}

function Stat({ label, value, icon: Icon, alert }: { label: string; value: number; icon: LucideIcon; alert?: boolean }) {
  return (
    <div data-alert={alert && value > 0 ? "true" : undefined} className="shipit-dashboard-stat flex min-w-0 flex-col justify-between gap-2 px-3 py-3 sm:px-4">
      <dt className="flex items-start justify-between gap-1 text-xs font-semibold leading-tight sm:items-center sm:text-sm">
        {label}
        <Icon aria-hidden className="hidden size-4 shrink-0 text-[#e9dfcc]/80 sm:block" strokeWidth={1.75} />
      </dt>
      <dd className={cx("font-display text-3xl leading-none tabular-nums sm:text-[2.65rem]")}>
        {value}
      </dd>
    </div>
  );
}

async function DashboardBody() {
  const auth = await getSessionUser();
  if (!auth) redirect("/login");
  const { user, session } = auth;
  if (session.sid) redirect(`/s/${session.sid}`);

  const rows = await listShipmentsFor(user, session);
  const now = new Date();
  const active = rows.filter((r) => r.shipment.status === "active");
  const atRisk = active.filter((r) => r.shipment.health.band !== "green").length;
  const openIssues = rows.reduce((sum, r) => sum + r.openIssues, 0);
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  const canCreate = user.role === "exporter" || user.role === "admin";
  const inbox = await inboxFor(
    active.map((r) => ({ id: r.shipment._id, code: r.shipment.code, title: r.shipment.title, role: r.role })),
    user._id,
  );

  return (
    <Shell
      controls={
        <>
          <span className="hidden max-w-[10rem] truncate text-sm font-medium text-ink-2 lg:inline">{user.name}</span>
          <Pill tone="ink" className="hidden sm:inline-flex">{ROLE_SHORT[user.role]}</Pill>
          {user.role === "admin" ? (
            <Link href="/admin" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-2.5 text-sm font-medium text-brand hover:bg-white">
              Admin
            </Link>
          ) : null}
          <NotificationBell userId={user._id} />
          <SignOutButton />
        </>
      }
    >
      <LiveRefresh />
      <div className="mb-3 flex justify-end">
        <Link href="/integrations" className="text-sm font-semibold text-brand underline underline-offset-4">
          {canCreate ? "Import CSV & API settings" : "API settings"}
        </Link>
      </div>

      <section className="shipit-dashboard-hero px-4 py-5 sm:px-7 sm:py-7 lg:px-10 lg:py-9" aria-labelledby="dashboard-title">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <p className="shipit-dashboard-eyebrow mb-3 flex items-center gap-2 text-[11px] font-medium text-[#9fd0d8]">
              <span className="h-px w-5 bg-[#9fd0d8]" aria-hidden />
              Shipment overview
            </p>
            <h1 id="dashboard-title" className="break-words font-display text-[clamp(2.75rem,6.2vw,5.25rem)] leading-[0.98] tracking-[-0.035em]">
              {greeting(now)}, <em className="text-[#e9dfcc]">{firstName}.</em>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 md:shrink-0">
            {canCreate ? (
              <Link href="/shipments/new" className="shipit-dashboard-action shipit-dashboard-action-primary">
                <Plus aria-hidden className="size-4" />
                New shipment
              </Link>
            ) : null}
            <Link href="/services" className="shipit-dashboard-action shipit-dashboard-action-glass">Service partners</Link>
            <Link href="/chat" className={cx("shipit-dashboard-action", canCreate ? "shipit-dashboard-action-glass" : "shipit-dashboard-action-primary")}>
              <MessagesSquare aria-hidden className="size-4" />
              Shipment chat
            </Link>
          </div>
        </div>

        <dl aria-label="Shipment status summary" className="mt-6 grid max-w-[34rem] grid-cols-3 gap-1.5 min-[375px]:gap-2.5 sm:mt-7 sm:gap-3">
          <Stat label="Active shipments" value={active.length} icon={Container} />
          <Stat label="At risk" value={atRisk} icon={TriangleAlert} alert />
          <Stat label="Open issues" value={openIssues} icon={CircleAlert} alert />
        </dl>
        {rows.length > 0 ? (
          <Link href="/dashboard#dashboard-shipments" replace className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#e9dfcc] underline-offset-4 hover:underline lg:hidden">
            View shipments <ArrowDown aria-hidden className="size-4" />
          </Link>
        ) : null}
      </section>

      <div className="mt-7 grid min-w-0 items-start gap-8 sm:mt-9 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)] xl:gap-9">
        <Inbox items={inbox} />
        <section id="dashboard-shipments" className="min-w-0 scroll-mt-20" aria-labelledby="dashboard-shipments-title">
          <h2 id="dashboard-shipments-title" className="mb-4 font-display text-[2rem] leading-none text-[#102f3d]">All <em className="text-[2.25rem] text-[#287f8e]">shipments</em></h2>
          {rows.length === 0 ? (
            <EmptyState title="No shipments yet">
              {canCreate
                ? "Create your first shipment to open a shared room for your partners."
                : "You will see a shipment here once an exporter adds you to one."}
            </EmptyState>
          ) : (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {rows.map((row) => (
                <ShipmentCard key={row.shipment._id} row={row} now={now} />
              ))}
            </div>
          )}
        </section>
      </div>
    </Shell>
  );
}
