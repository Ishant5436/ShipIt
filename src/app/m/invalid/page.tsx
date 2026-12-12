import type { Metadata } from "next";
import { Link2Off } from "lucide-react";
import { Accent, ButtonLink, Card, Display, Logo, SectionLabel } from "@/components/ui";

export const metadata: Metadata = { title: "Link not valid - ShipIt" };

type SearchParams = Promise<{ reason?: string | string[] }>;

// Rendered in one pass (no Suspense): the message depends only on ?reason.
export default async function InvalidLinkPage({ searchParams }: { searchParams: SearchParams }) {
  const { reason } = await searchParams;
  const value = Array.isArray(reason) ? reason[0] : reason;
  return (
    <>
      <header className="border-b border-rose/70">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-end px-4 sm:px-6">
          <Logo />
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-10 sm:px-6 sm:py-16">
        <Message expired={value === "expired"} />
      </main>
    </>
  );
}

function Message({ expired }: { expired: boolean }) {
  return (
    <>
      <SectionLabel className="mb-6">
        Magic link
      </SectionLabel>
      <Display>
        {expired ? (
          <>
            This link has <Accent>expired.</Accent>
          </>
        ) : (
          <>
            This link is not <Accent>valid.</Accent>
          </>
        )}
      </Display>
      <Card className="mt-8">
        <div className="flex items-start gap-3">
          <Link2Off aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
          <div className="min-w-0 space-y-2 text-sm text-ink-2">
            {expired ? (
              <p>
                Magic links stop working 72 hours after they are sent, or as soon as you set a password. If you have
                set one, sign in with it instead.
              </p>
            ) : (
              <p>We could not find a shipment for this link. It may have been copied with a character missing.</p>
            )}
            <p>
              Ask the exporter who invited you to resend the link. You will get a new email with a fresh 72 hour
              link, and you can open it straight from your phone.
            </p>
          </div>
        </div>
      </Card>
      <div className="mt-6">
        <ButtonLink href="/login" variant="secondary">
          Go to sign in
        </ButtonLink>
      </div>
    </>
  );
}
