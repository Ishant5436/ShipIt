"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { LoaderCircle } from "lucide-react";
import { Accent, ButtonLink, Display, Logo } from "@/components/ui";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

type State = { status: "working" } | { status: "error"; message: string };

/** Resolves with the access token once supabase-js finishes parsing the URL, or null after `ms`. */
function waitForToken(supabase: SupabaseClient, ms: number): Promise<string | null> {
  return new Promise((resolve) => {
    let unsubscribe = () => {};
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(null);
    }, ms);
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(session.access_token);
    });
    unsubscribe = () => data.subscription.unsubscribe();
  });
}

/**
 * Landing page of the Supabase email link. supabase-js reads the tokens from
 * the URL, we hand the access token to POST /api/auth/supabase to get a ShipIt
 * session cookie, then open shipment chat.
 */
export default function AuthCallbackPage() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "working" });

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        if (!SUPABASE_URL || !SUPABASE_ANON) throw new Error("Supabase sign-in is not configured");
        const supabase = createClient(SUPABASE_URL, SUPABASE_ANON);
        const { data, error } = await supabase.auth.getSession();
        if (error) throw new Error(error.message);
        const token = data.session?.access_token ?? (await waitForToken(supabase, 4000));
        if (!token) throw new Error("This sign-in link is invalid or has expired. Request a new one.");

        const res = await fetch("/api/auth/supabase", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: token }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error ?? `Sign-in failed (${res.status})`);
        }
        if (!cancelled) router.replace("/chat");
      } catch (err) {
        if (!cancelled) setState({ status: "error", message: err instanceof Error ? err.message : "Sign-in failed" });
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6">
      <Logo className="mb-8" />
      {state.status === "working" ? (
        <div role="status" className="flex items-center gap-3 text-ink-2">
          <LoaderCircle aria-hidden className="h-5 w-5 animate-spin text-brand" />
          <p className="text-sm">Signing you in...</p>
        </div>
      ) : (
        <div role="alert">
          <Display as="h2">
            Could not sign you <Accent>in.</Accent>
          </Display>
          <p className="mb-6 mt-3 break-words text-sm text-ink-2">{state.message}</p>
          <ButtonLink href="/login">Back to sign in</ButtonLink>
        </div>
      )}
    </main>
  );
}
