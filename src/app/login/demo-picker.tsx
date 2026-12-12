"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Pill, cx } from "@/components/ui";

export type PickerUser = { id: string; name: string; org: string; role: string };
export type PickerGroup = { role: string; label: string; pill: string; users: PickerUser[] };

/**
 * Demo sign-in: one card per seeded user, grouped by role. Clicking a card
 * POSTs /api/auth/demo and opens shipment chat.
 */
export function DemoPicker({ groups }: { groups: PickerGroup[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(userId: string) {
    setPending(userId);
    setError(null);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Sign-in failed (${res.status})`);
      }
      router.replace("/chat");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setPending(null);
    }
  }

  if (groups.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-rose bg-paper/60 px-4 py-6 text-sm text-muted">
        No users found. Run <code className="font-mono text-ink-2">pnpm seed</code> to create the demo users, then reload.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      {error ? (
        <p role="alert" className="rounded-xl border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {groups.map((group) => (
        <section key={group.role} aria-label={group.label}>
          <h3 className="mb-3 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-2">{group.label}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => pick(u.id)}
                disabled={pending !== null}
                className={cx(
                  "flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-rose bg-paper px-4 py-3 text-left transition-colors",
                  "hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
                  "disabled:cursor-not-allowed disabled:opacity-60",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate font-display text-xl leading-tight text-ink">{u.name}</span>
                  <span className="block truncate text-sm text-muted">{u.org}</span>
                </span>
                {pending === u.id ? (
                  <LoaderCircle aria-label="Signing in" className="h-4 w-4 shrink-0 animate-spin text-teal" />
                ) : (
                  <Pill tone="brand" className="shrink-0">
                    {group.pill}
                  </Pill>
                )}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
