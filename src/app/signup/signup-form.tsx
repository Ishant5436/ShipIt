"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, Eye, EyeOff } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { FormMessage } from "@/components/auth-shell";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, validatePassword } from "@/lib/password-policy";

export const SIGNUP_ROLE_CHOICES = [
  { id: "exporter", label: "Exporter" },
  { id: "forwarder", label: "Freight forwarder" },
  { id: "cha", label: "Customs broker (CHA)" },
  { id: "transporter", label: "Transporter" },
  { id: "shipping_line", label: "Shipping line" },
  { id: "warehouse", label: "Warehouse" },
] as const;

/** Self-service sign-up. The server re-checks everything; these checks only give early hints. */
export function SignupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [org, setOrg] = useState("");
  const [role, setRole] = useState<(typeof SIGNUP_ROLE_CHOICES)[number]["id"]>("exporter");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problems = password ? validatePassword(password, { email, name }) : [];
  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = name.trim().length >= 2 && email.includes("@") && org.trim().length >= 2 && password && problems.length === 0 && confirm === password;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, org, role, password }),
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
      <Field label="Full name">
        <Input name="name" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Asha Mehta" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Work email">
          <Input type="email" name="email" autoComplete="email" inputMode="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
        </Field>
        <Field label="Company">
          <Input name="organization" autoComplete="organization" required maxLength={120} value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Asha Exports" />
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Password">
          <div className="relative">
            <Input
              type={show ? "text" : "password"}
              name="new-password"
              autoComplete="new-password"
              required
              maxLength={MAX_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby="password-hint"
              className="pr-11"
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted hover:text-brand"
              aria-label={show ? "Hide password" : "Show password"}
            >
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </Field>
        <Field label="Confirm">
          <Input
            type={show ? "text" : "password"}
            name="confirm-password"
            autoComplete="new-password"
            required
            maxLength={MAX_PASSWORD_LENGTH}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={mismatch}
          />
        </Field>
      </div>
      <p id="password-hint" className="-mt-1 text-xs leading-relaxed text-muted" aria-live="polite">
        {problems.length > 0 ? problems[0] : mismatch ? "The passwords do not match." : `At least ${MIN_PASSWORD_LENGTH} characters. Common words and your name or email are rejected.`}
      </p>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <Button type="submit" disabled={busy || !ready}>
        {busy ? "Creating account..." : "Create account"}
        {busy ? null : <ArrowUpRight aria-hidden className="size-4" />}
      </Button>
    </form>
  );
}
