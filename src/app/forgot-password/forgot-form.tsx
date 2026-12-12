"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button, Field, Input } from "@/components/ui";
import { FormMessage } from "@/components/auth-shell";

export function ForgotForm({ outboxHint }: { outboxHint: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (res.ok) setSent(data.message ?? "Check your email.");
      else setError(data.error ?? "Something went wrong. Try again.");
    } catch {
      setError("Could not reach ShipIt. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage tone="info">{sent}</FormMessage>
        {outboxHint ? (
          <p className="text-xs text-muted">
            Local demo: email is not sent. Open{" "}
            <Link href="/dev/outbox" className="font-medium text-brand hover:underline">
              the dev outbox
            </Link>{" "}
            to click the link.
          </p>
        ) : null}
        <Button variant="secondary" type="button" onClick={() => setSent(null)}>
          Use a different email
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="Email">
        <Input
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
        />
      </Field>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <Button type="submit" disabled={busy || !email}>
        {busy ? "Sending..." : "Send reset link"}
      </Button>
    </form>
  );
}
