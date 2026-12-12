"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import { Mail } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** Email sign-in for production: Supabase emails a link that lands on /auth/callback. */
export function EmailForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient(SUPABASE_URL, SUPABASE_ANON);
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (otpError) throw new Error(otpError.message);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the sign-in link");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div role="status" className="rounded-2xl border border-rose bg-paper p-5">
        <p className="font-display text-xl text-ink">Check your inbox</p>
        <p className="mt-2 text-sm text-ink-2">
          We sent a sign-in link to <span className="break-all font-medium">{email.trim()}</span>. Open it on this device to
          continue.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-rose bg-paper p-5">
      <Field label="Work email" hint="Use the address your exporter invited. We email you a one-time link.">
        <Input
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          required
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy || email.trim() === ""} className="w-full sm:w-auto">
        <Mail aria-hidden className="h-4 w-4" />
        {busy ? "Sending..." : "Email me a sign-in link"}
      </Button>
    </form>
  );
}
