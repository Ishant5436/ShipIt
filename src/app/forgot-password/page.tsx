import type { Metadata } from "next";
import Link from "next/link";
import { Accent } from "@/components/ui";
import { AuthShell } from "@/components/auth-shell";
import { modes } from "@/lib/env";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Forgot password - ShipIt", robots: { index: false } };

export default function ForgotPasswordPage() {
  const outboxHint = !modes.resend && !modes.supabaseAuth && process.env.NODE_ENV !== "production";
  return (
    <AuthShell
      label="Account recovery"
      title={
        <>
          Forgot your <Accent>password?</Accent>
        </>
      }
      intro="Enter the email you use for ShipIt. If it matches an account, we will email a reset link that works once and expires in 30 minutes."
      footer={
        <Link href="/login" className="font-medium text-brand hover:underline">
          Back to sign in
        </Link>
      }
    >
      <ForgotForm outboxHint={outboxHint} />
    </AuthShell>
  );
}
