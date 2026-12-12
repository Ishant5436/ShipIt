import type { ReactNode } from "react";
import { HeroAuthLayout } from "./auth/hero-auth";

/** Shared frame for forgot-password and reset-password: the same hero layout as sign-in. */
export function AuthShell({
  label,
  title,
  accent,
  intro,
  children,
  footer,
}: {
  label: string;
  title: string;
  accent: string;
  intro?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <HeroAuthLayout eyebrow={label} title={title} accent={accent} intro={intro} footer={footer}>
      {children}
    </HeroAuthLayout>
  );
}

/** Inline alert used by the auth forms (role=alert for errors, status for info). */
export function FormMessage({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-xl border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger"
          : "rounded-xl border border-ok/30 bg-ok/5 px-3 py-2 text-sm text-ink"
      }
    >
      {children}
    </p>
  );
}
