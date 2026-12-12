"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Eye, EyeOff } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { FormMessage } from "@/components/auth-shell";
import { validatePassword } from "@/lib/password-policy";

type Stage = "loading" | "ready" | "missing";

/**
 * Local mode: the email link is /reset-password#token=...; the fragment never
 * reaches a server, and we strip it from the address bar as soon as we read it.
 * Supabase mode: supabase-js reads its recovery link and fires PASSWORD_RECOVERY;
 * we then call updateUser() and hand the access token to ShipIt.
 */
// Browser-only: the token lives in location.hash, which the server never sees.
export const ResetForm = dynamic(() => Promise.resolve(ResetFormInner), {
  ssr: false,
  loading: () => <p className="text-sm text-muted">Checking your link...</p>,
});

function readHashToken(): string | null {
  return new URLSearchParams(window.location.hash.slice(1)).get("token");
}

function ResetFormInner({ supabase }: { supabase: boolean }) {
  const router = useRouter();
  const [token] = useState<string | null>(() => (supabase ? null : readHashToken()));
  const [sb] = useState<SupabaseClient | null>(() =>
    supabase ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "") : null,
  );
  const [stage, setStage] = useState<Stage>(() => (supabase ? "loading" : token ? "ready" : "missing"));
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Strip the token from the address bar (history, screen shares) once read.
  useEffect(() => {
    if (token) window.history.replaceState(null, "", window.location.pathname);
  }, [token]);

  useEffect(() => {
    if (!sb) return;
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || session) setStage("ready");
    });
    void sb.auth.getSession().then(({ data: s }) => setStage(s.session ? "ready" : "missing"));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  const problems = useMemo(() => (password ? validatePassword(password, { email: "" }) : []), [password]);
  const mismatch = confirm.length > 0 && confirm !== password;
  const canSubmit = password.length > 0 && problems.length === 0 && confirm === password && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      let res: Response;
      if (supabase && sb) {
        const { error: upErr } = await sb.auth.updateUser({ password });
        if (upErr) throw new Error(upErr.message);
        const { data } = await sb.auth.getSession();
        res = await fetch("/api/auth/recovery", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: data.session?.access_token }),
        });
      } else {
        res = await fetch("/api/auth/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, password }),
        });
      }
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Could not reset the password.");
        return;
      }
      router.replace("/chat");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  }

  if (stage === "loading") return <p className="text-sm text-muted">Checking your link...</p>;
  if (stage === "missing") {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage tone="error">This reset link is invalid or has expired. Links work once and last 30 minutes.</FormMessage>
        <Link href="/forgot-password" className="text-sm font-medium text-teal hover:underline">
          Request a new link
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="New password" hint="At least 10 characters. A short sentence works well.">
        <div className="relative">
          <Input
            type={show ? "text" : "password"}
            name="password"
            autoComplete="new-password"
            required
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="pr-11"
            aria-describedby="pw-problems"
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
      {problems.length ? (
        <ul id="pw-problems" className="-mt-2 list-disc pl-5 text-xs text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      <Field label="Confirm new password">
        <Input
          type={show ? "text" : "password"}
          name="confirm"
          autoComplete="new-password"
          required
          maxLength={128}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </Field>
      {mismatch ? <p className="-mt-2 text-xs text-danger">The passwords do not match.</p> : null}
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <Button type="submit" disabled={!canSubmit}>
        {busy ? "Saving..." : "Save new password"}
      </Button>
    </form>
  );
}
