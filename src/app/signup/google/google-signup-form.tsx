"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { FormMessage } from "@/components/auth-shell";
import { SIGNUP_ROLE_CHOICES } from "../signup-form";

/** Company and role for a new Google user. Email comes from Google and cannot be changed here. */
export function GoogleSignupForm({ email, defaultName }: { email: string; defaultName: string }) {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [org, setOrg] = useState("");
  const [role, setRole] = useState<(typeof SIGNUP_ROLE_CHOICES)[number]["id"]>("exporter");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().length >= 2 && org.trim().length >= 2;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/google/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, org, role }),
      });
      if (res.ok) {
        router.replace("/chat");
        router.refresh();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "Could not create the account.");
    } catch {
      setError("Could not reach ShipIt. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="Google account">
        <Input type="email" value={email} readOnly aria-readonly="true" className="bg-[#f3ede1]" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name">
          <Input name="name" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Company">
          <Input name="organization" autoComplete="organization" required maxLength={120} value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Asha Exports" autoFocus />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-2">I work as</legend>
        <div className="flex flex-wrap gap-2">
          {SIGNUP_ROLE_CHOICES.map((r) => (
            <label key={r.id} className="shipit-auth-role">
              <input type="radio" name="role" value={r.id} checked={role === r.id} onChange={() => setRole(r.id)} className="sr-only" />
              {r.label}
            </label>
          ))}
        </div>
      </fieldset>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <Button type="submit" disabled={busy || !ready}>
        {busy ? "Creating account..." : "Create account"}
        {busy ? null : <ArrowUpRight aria-hidden className="size-4" />}
      </Button>
    </form>
  );
}
