import { ArrowLeft } from "lucide-react";
import { Accent, AppBar, ButtonLink, Card, Display, SectionLabel, Stripes } from "@/components/ui";

/**
 * Shown by /s/[id] when requireMember rejects with 403 or 404 (imported by
 * src/app/s/[id]/page.tsx). `message` is the HttpError text, which is written
 * for end users.
 */
export function NoAccess({ status, message }: { status: number; message: string }) {
  const missing = status === 404;
  return (
    <>
      <AppBar
        left={
          <ButtonLink href="/dashboard" variant="ghost" className="px-0">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Dashboard
          </ButtonLink>
        }
      />
      <main className="mx-auto flex w-full max-w-xl flex-1 items-center px-4 py-12 sm:px-6">
        <Card className="relative w-full overflow-hidden p-6 sm:p-8">
          <Stripes className="absolute -bottom-10 -left-10 h-40 w-40" />
          <div className="relative">
            <SectionLabel>{missing ? "Not found" : "No access"}</SectionLabel>
            <Display as="h1" className="mt-4 text-3xl sm:text-4xl">
              {missing ? (
                <>
                  This shipment <Accent>does not exist.</Accent>
                </>
              ) : (
                <>
                  You are not on <Accent>this shipment.</Accent>
                </>
              )}
            </Display>
            <p className="mt-3 text-sm text-ink-2">{message}</p>
            <p className="mt-1 text-sm text-muted">Ask the exporter to send you a fresh invite link if you should be here.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink href="/dashboard">Go to my shipments</ButtonLink>
              <ButtonLink href="/login" variant="secondary">
                Sign in as someone else
              </ButtonLink>
            </div>
          </div>
        </Card>
      </main>
    </>
  );
}
