"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui";

/** Ends the session with POST /api/auth/logout, then returns to the sign-in page. */
export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch (err) {
      console.warn("logout request failed", err);
    }
    router.push("/login");
    router.refresh();
  }

  return (
    <Button variant="ghost" onClick={signOut} disabled={busy} aria-label="Sign out" className="px-3">
      <LogOut aria-hidden className="h-4 w-4" />
      <span className="hidden sm:inline">Sign out</span>
    </Button>
  );
}
