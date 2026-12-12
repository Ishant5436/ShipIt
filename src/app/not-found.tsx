import Link from "next/link";
import { Accent, ButtonLink, Logo } from "@/components/ui";

/** Shown for unknown URLs and whenever a page calls notFound(). Figma "Not found". */
export default function NotFound() {
  return (
    <>
      <header className="border-b border-ink/12">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6">
          <Link href="/" aria-label="ShipIt home">
            <Logo />
          </Link>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:py-20">
        <div className="w-full max-w-lg rounded-[1.25rem] border border-ink/10 bg-paper p-6 shadow-[0_12px_32px_rgba(16,47,61,0.08)] sm:p-9">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.13em] text-teal">404 / Not found</p>
          <h1 className="mt-3 font-display text-4xl leading-[1.05] text-ink">
            This page is <Accent>missing.</Accent>
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-muted">
            The address may be mistyped, or the shipment may belong to someone else. Head back to your dashboard to find it.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink href="/dashboard" className="min-h-12 px-6">
              Go to dashboard
            </ButtonLink>
            <ButtonLink href="/chat" variant="secondary" className="min-h-12 px-6">
              Open chat
            </ButtonLink>
          </div>
        </div>
      </main>
    </>
  );
}
