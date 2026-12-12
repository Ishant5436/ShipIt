import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { FirewallNote, HeroAuthLayout } from "@/components/auth/hero-auth";
import { getSessionUser } from "@/lib/auth";
import { PENDING_COOKIE, unseal, type PendingGoogle } from "@/lib/google-oauth";
import { GoogleSignupForm } from "./google-signup-form";

export const metadata: Metadata = { title: "Finish your account - ShipIt" };

export default function GoogleSignupPage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-muted">Loading...</p>}>
      <GoogleSignupBody />
    </Suspense>
  );
}

async function GoogleSignupBody() {
  await connection();
  const auth = await getSessionUser();
  if (auth) redirect(auth.session.sid ? `/s/${auth.session.sid}` : "/chat");
  const pending = unseal<PendingGoogle>("pending", (await cookies()).get(PENDING_COOKIE)?.value);
  if (!pending) redirect("/signup?error=google_expired");

  return (
    <HeroAuthLayout
      eyebrow="ALMOST THERE"
      title="Finish your"
      accent="account."
      intro="Google confirmed your email. Add your company and role so partners know who you are."
      footer={
        <p>
          Not you? <Link href="/signup">Use a different account</Link>
        </p>
      }
    >
      <div className="flex flex-col gap-4">
        <GoogleSignupForm email={pending.email} defaultName={pending.name} />
        <FirewallNote>Signed in through Google with PKCE and a one-time state check. Your password is never shared with ShipIt.</FirewallNote>
      </div>
    </HeroAuthLayout>
  );
}
