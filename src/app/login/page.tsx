import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { FirewallNote, HeroAuthLayout } from "@/components/auth/hero-auth";
import { GoogleButton, googleErrorMessage } from "@/components/auth/google-button";
import { FormMessage } from "@/components/auth-shell";
import { ButtonLink } from "@/components/ui";
import { PasswordForm } from "./password-form";
import { cols } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { modes } from "@/lib/env";
import { ROLES, ROLE_LABEL } from "@/lib/types";
import { ROLE_SHORT } from "@/app/dashboard/format";
import { DemoPicker, type PickerGroup } from "./demo-picker";
import { EmailForm } from "./email-form";

export const metadata: Metadata = { title: "Sign in - ShipIt" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-muted">Loading...</p>}>
      <LoginBody searchParams={searchParams} />
    </Suspense>
  );
}

async function LoginBody({ searchParams }: { searchParams: SearchParams }) {
  // Both branches depend on the environment and the database, so wait for a real request.
  await connection();
  const googleError = googleErrorMessage((await searchParams).error);
  const auth = await getSessionUser();
  if (auth) redirect(auth.session.sid ? `/s/${auth.session.sid}` : "/chat");

  const signIn = (picker: ReactNode) => (
    <HeroAuthLayout
      eyebrow="WELCOME BACK"
      title="Sign in to your"
      accent="shipments."
      intro="Open the conversation with your shipment partners."
      wide={picker !== null}
      footer={
        <div className="space-y-5">
          {modes.supabaseAuth ? (
            <div>
              <p className="mb-3">Or get a one-time sign-in link by email:</p>
              <EmailForm />
            </div>
          ) : null}
          <p>Joining one shipment? Open the link in your invitation email to go straight to its room.</p>
          {picker}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {googleError ? <FormMessage tone="error">{googleError}</FormMessage> : null}
        <PasswordForm />
        <p className="shipit-auth-divider">or</p>
        <GoogleButton intent="login" label="Continue with Google" />
        <ButtonLink href="/signup" variant="secondary" className="shipit-auth-pill w-full">
          Create an account <ArrowUpRight aria-hidden className="size-4" />
        </ButtonLink>
        <FirewallNote>
          Protected by the ShipIt firewall: rate limits per IP, a 15 minute lock after 5 failed attempts, and same-origin checks on every sign-in.
        </FirewallNote>
      </div>
    </HeroAuthLayout>
  );

  // The click-to-sign-in picker only exists when DEMO_LOGIN=on.
  if (!modes.demoLogin) return signIn(null);

  const { users } = await cols();
  const all = await users.find().sort({ name: 1 }).toArray();
  const groups: PickerGroup[] = ROLES.map((role) => ({
    role,
    label: ROLE_LABEL[role],
    pill: ROLE_SHORT[role],
    users: all.filter((u) => u.role === role).map((u) => ({ id: u._id, name: u.name, org: u.org, role: u.role })),
  })).filter((g) => g.users.length > 0);

  return signIn(
    <section aria-labelledby="demo-title" className="rounded-[1.25rem] border border-rose bg-paper px-4 py-6 sm:px-6">
      <h2 id="demo-title" className="font-display text-3xl text-ink">Try a demo role</h2>
      <p className="mb-5 mt-2 text-sm leading-relaxed text-ink-2">
        Choose a partner to see their messages, next steps, and shipment permissions.
      </p>
      <DemoPicker groups={groups} />
    </section>,
  );
}
