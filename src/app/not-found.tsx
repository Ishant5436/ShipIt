import Link from "next/link";
import { Accent, ButtonLink, Display, Logo, SectionLabel } from "@/components/ui";

/** Shown for unknown URLs and whenever a page calls notFound(). */
export default function NotFound() {
  return (
    <>
      <header className="border-b border-rose/70">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-end px-4 sm:px-6">
          <Link href="/" aria-label="ShipIt home">
            <Logo />
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-12 sm:px-6 sm:py-20">
        <SectionLabel index="404" className="mb-6">
          Not found
        </SectionLabel>
        <Display>
          This page is <Accent>missing.</Accent>
        </Display>
        <p className="mb-8 mt-4 text-sm text-ink-2">
          The address may be mistyped, or the shipment may belong to someone else. Head back to your dashboard to find it.
        </p>
        <ButtonLink href="/dashboard">Go to dashboard</ButtonLink>
      </main>
    </>
  );
}
