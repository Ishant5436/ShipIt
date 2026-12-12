import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { ArrowLeft, Ship } from "lucide-react";
import { Accent, Card, Display, Logo } from "@/components/ui";
import { PasswordForm } from "./password-form";
import { cols } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { modes } from "@/lib/env";
import { ROLES, ROLE_LABEL } from "@/lib/types";
import { ROLE_SHORT } from "@/app/dashboard/format";
import { DemoPicker, type PickerGroup } from "./demo-picker";
import { EmailForm } from "./email-form";

export const metadata: Metadata = { title: "Sign in - ShipIt" };

export default function LoginPage() {
  return (
    <>
      <header className="border-b border-rose/70 bg-paper">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="ShipIt home" className="inline-flex min-h-11 items-center gap-3">
            <span className="grid size-9 place-items-center rounded-full bg-ink text-white">
              <Ship aria-hidden className="size-[17px]" />
            </span>
            <Logo className="tracking-[0.31em]" />
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-ink-2 hover:text-brand">
            <ArrowLeft aria-hidden className="size-4" /> Back to home
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <Suspense fallback={<p className="text-sm text-muted">Loading...</p>}>
          <LoginBody />
        </Suspense>
      </main>
    </>
  );
}

async function LoginBody() {
  // Both branches depend on the environment and the database, so wait for a real request.
  await connection();
  const auth = await getSessionUser();
  if (auth) redirect(auth.session.sid ? `/s/${auth.session.sid}` : "/chat");

  const signIn = (
    <div className="max-w-lg">
      <Display className="text-[clamp(2.5rem,7vw,3.65rem)]">
        Welcome <Accent>back.</Accent>
      </Display>
      <p className="mb-6 mt-3 max-w-sm text-sm leading-relaxed text-ink-2">
        Sign in to open the conversation with your shipment partners.
      </p>
      <Card>
        <PasswordForm />
      </Card>
      {modes.supabaseAuth ? (
        <div className="mt-6">
          <p className="mb-3 text-sm text-ink-2">Or get a one-time sign-in link by email:</p>
          <EmailForm />
        </div>
      ) : null}
      <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
        Joining a single shipment? Open the link in your invitation email to go directly to its room.
      </p>
    </div>
  );

  // The click-to-sign-in picker only exists when DEMO_LOGIN=on.
  if (!modes.demoLogin) return signIn;

  const { users } = await cols();
  const all = await users.find().sort({ name: 1 }).toArray();
  const groups: PickerGroup[] = ROLES.map((role) => ({
    role,
    label: ROLE_LABEL[role],
    pill: ROLE_SHORT[role],
    users: all.filter((u) => u.role === role).map((u) => ({ id: u._id, name: u.name, org: u.org, role: u.role })),
  })).filter((g) => g.users.length > 0);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-12">
      {signIn}
      <section aria-labelledby="demo-title" className="rounded-[1.75rem] border border-rose bg-[#fdf8f4] px-4 py-6 shadow-sm sm:px-7">
        <h2 id="demo-title" className="font-display text-4xl text-ink">Try a demo role</h2>
        <p className="mb-6 mt-2 text-sm leading-relaxed text-ink-2">
          Choose a partner to see their messages, next steps, and shipment permissions.
        </p>
        <DemoPicker groups={groups} />
      </section>
    </div>
  );
}
