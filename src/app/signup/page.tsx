import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { FirewallNote, HeroAuthLayout } from "@/components/auth/hero-auth";
import { GoogleButton, googleErrorMessage } from "@/components/auth/google-button";
import { FormMessage } from "@/components/auth-shell";
import { getSessionUser } from "@/lib/auth";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create account - ShipIt" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-muted">Loading...</p>}>
      <SignupBody searchParams={searchParams} />
    </Suspense>
  );
}

async function SignupBody({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const googleError = googleErrorMessage((await searchParams).error);
  const auth = await getSessionUser();
  if (auth) redirect(auth.session.sid ? `/s/${auth.session.sid}` : "/chat");

  return (
    <HeroAuthLayout
      eyebrow="CREATE ACCOUNT"
      title="Join the connected"
      accent="platform."
      intro="One account for every shipment room, chat and document you work on."
      wide
      footer={
        <p>
          Already have an account? <Link href="/login">Sign in</Link>
        </p>
      }
    >
      <div className="flex flex-col gap-4">
        {googleError ? <FormMessage tone="error">{googleError}</FormMessage> : null}
        <GoogleButton intent="signup" label="Sign up with Google" />
        <p className="shipit-auth-divider">or with email</p>
        <SignupForm />
        <FirewallNote>
          Sign-ups are rate limited per IP and per email, and every request is checked for same-origin before it reaches the database.
        </FirewallNote>
      </div>
    </HeroAuthLayout>
  );
}
