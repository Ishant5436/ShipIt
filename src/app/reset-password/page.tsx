import type { Metadata } from "next";
import Link from "next/link";
import { Accent } from "@/components/ui";
import { AuthShell } from "@/components/auth-shell";
import { modes } from "@/lib/env";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Reset password - ShipIt", robots: { index: false } };

export default function ResetPasswordPage() {
  return (
    <AuthShell
      label="Account recovery"
      title={
        <>
          Choose a new <Accent>password.</Accent>
        </>
      }
      intro="Saving signs you out on every other device, including old magic-link sessions."
      footer={
        <Link href="/forgot-password" className="font-medium text-brand hover:underline">
          Need a new reset link?
        </Link>
      }
    >
      <ResetForm supabase={modes.supabaseAuth} />
    </AuthShell>
  );
}
