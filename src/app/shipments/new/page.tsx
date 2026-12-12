import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Accent, AppBar, Display, SectionLabel } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { ShipmentForm } from "./shipment-form";

export const metadata: Metadata = { title: "New shipment - ShipIt" };

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <AppBar
        left={
          <Link href="/dashboard" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-ink-2 hover:text-brand">
            <ArrowLeft aria-hidden className="h-4 w-4" />
            Dashboard
          </Link>
        }
      />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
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
      <SectionLabel index="01" className="mb-4">
        New shipment
      </SectionLabel>
      <Display>
        Open a shared <Accent>room.</Accent>
      </Display>
      <p className="mb-8 mt-3 max-w-xl text-sm text-ink-2">
        Enter the basics, then invite your forwarder, customs broker and transporter on the next screen. Each partner gets
        a link that works for 72 hours.
      </p>
      <ShipmentForm />
    </Shell>
  );
}
