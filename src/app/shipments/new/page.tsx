import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Accent, AppBar } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { ShipmentForm } from "./shipment-form";

export const metadata: Metadata = { title: "New shipment - ShipIt" };

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <AppBar
        left={
          <Link
            href="/dashboard"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-ink/15 px-3.5 font-display text-sm font-semibold text-ink hover:border-teal hover:text-teal"
          >
            <ArrowLeft aria-hidden className="h-4 w-4" />
            Dashboard
          </Link>
        }
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">{children}</main>
    </>
  );
}

export default function NewShipmentPage() {
  return (
    <Suspense
      fallback={
        <Shell>
          <p className="text-sm text-muted">Loading...</p>
        </Shell>
      }
    >
      <NewShipmentBody />
    </Suspense>
  );
}

async function NewShipmentBody() {
  const auth = await getSessionUser();
  if (!auth) redirect("/login");
  if (auth.session.sid) redirect(`/s/${auth.session.sid}`);
  if (auth.user.role !== "exporter" && auth.user.role !== "admin") redirect("/dashboard");

  return (
    <Shell>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-10">
        <aside className="shipit-intro-panel lg:sticky lg:top-22">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.13em] text-seafoam">01 / New shipment</p>
          <h1 className="mt-4 font-display text-[2.4rem] leading-[1.04] text-ivory sm:text-[2.75rem]">
            Open a shared <Accent>room.</Accent>
          </h1>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-sand">
            Enter the basics, then invite your forwarder, customs broker and transporter on the next screen. Each partner
            gets a link that works for 72 hours.
          </p>
          <ol className="mt-7 hidden space-y-4 sm:block">
            {STEPS.map(([title, detail], i) => (
              <li key={title} className="flex items-center gap-3.5">
                <span
                  aria-hidden
                  className={
                    i === 0
                      ? "grid size-8 shrink-0 place-items-center rounded-full bg-sand font-display text-xs font-bold text-ink"
                      : "grid size-8 shrink-0 place-items-center rounded-full border border-sand/40 font-display text-xs font-bold text-sand"
                  }
                >
                  {i + 1}
                </span>
                <span>
                  <span className="block font-display text-sm font-semibold text-ivory">{title}</span>
                  <span className="block text-xs text-sand/75">{detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </aside>
        <ShipmentForm />
      </div>
    </Shell>
  );
}

const STEPS = [
  ["Shipment basics", "Route, mode, dates and values"],
  ["Invite partners", "Magic links, no passwords needed"],
  ["Share documents", "Invoice and packing list first"],
] as const;
