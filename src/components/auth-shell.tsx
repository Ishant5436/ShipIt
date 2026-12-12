import Link from "next/link";
import type { ReactNode } from "react";
import { Card, Display, Logo, SectionLabel, Stripes } from "./ui";

/** Shared frame for sign-in, forgot-password and reset-password pages. */
export function AuthShell({
  label,
  title,
  intro,
  children,
  footer,
}: {
  label: string;
  title: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <>
      <header className="border-b border-rose/70">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-end px-4 sm:px-6">
          <Link href="/" aria-label="ShipIt home">
            <Logo />
          </Link>
        </div>
      </header>
      <main className="relative mx-auto w-full max-w-md flex-1 px-4 py-10 sm:py-16">
        <Stripes className="absolute -left-24 bottom-6 hidden h-40 w-40 sm:block" />
        <SectionLabel>{label}</SectionLabel>
        <Display className="mt-4">{title}</Display>
        {intro ? <p className="mt-3 text-sm leading-relaxed text-muted">{intro}</p> : null}
        <Card className="mt-6">{children}</Card>
        {footer ? <div className="mt-5 text-sm text-muted">{footer}</div> : null}
      </main>
    </>
  );
}

/** Inline alert used by the auth forms (role=alert for errors, status for info). */
export function FormMessage({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-xl border border-brand/40 bg-brand/5 px-3 py-2 text-sm text-brand"
          : "rounded-xl border border-ok/30 bg-ok/5 px-3 py-2 text-sm text-ink"
      }
    >
      {children}
    </p>
  );
}
