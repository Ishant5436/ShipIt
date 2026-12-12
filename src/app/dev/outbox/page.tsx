import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Accent, AppBar, Card, Display, EmptyState, Pill, SectionLabel, fmtDate } from "@/components/ui";
import { cols } from "@/lib/db";
import { modes } from "@/lib/env";

export const metadata: Metadata = { title: "Email outbox - ShipIt" };

export default function OutboxPage() {
  return (
    <Suspense
      fallback={
        <Shell>
          <p className="text-sm text-muted">Loading the outbox...</p>
        </Shell>
      }
    >
      <OutboxBody />
    </Suspense>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <AppBar />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </>
  );
}

/** Matches http(s) URLs and leaves trailing sentence punctuation outside the link. */
const URL_PATTERN = /(https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)])/g;

/** Plain text with every http(s) URL turned into a link. split() with one capture group puts URLs at odd indexes. */
function LinkedText({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} className="break-all font-medium text-teal underline underline-offset-2">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

async function OutboxBody() {
  await connection();
  if (process.env.NODE_ENV === "production" && modes.resend) notFound();

  const { outbox } = await cols();
  const emails = await outbox.find().sort({ createdAt: -1 }).limit(50).toArray();

  return (
    <Shell>
      <SectionLabel index="DEV" className="mb-4">
        Email outbox
      </SectionLabel>
      <Display>
        Sent <Accent>mail.</Accent>
      </Display>
      <p className="mt-3 max-w-2xl text-sm text-ink-2">
        Every email ShipIt sends is recorded here, so a magic link can be opened without a mail provider. Showing the
        50 newest. Open magic links in a private window: a link opened in this browser replaces your current sign-in.
      </p>

      <div className="mt-8 space-y-4">
        {emails.length === 0 ? (
          <EmptyState title="The outbox is empty">Invite a partner to a shipment and the email will appear here.</EmptyState>
        ) : (
          emails.map((m) => (
            <Card key={m._id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 break-all text-sm text-ink-2">
                  <span className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted">To </span>
                  {m.to}
                </p>
                <div className="flex items-center gap-2">
                  <Pill tone="muted">{m.provider}</Pill>
                  <Pill tone={m.status === "sent" ? "green" : m.status === "failed" ? "red" : "amber"}>{m.status}</Pill>
                </div>
              </div>
              <h2 className="mt-2 break-words font-display text-xl leading-snug text-ink">{m.subject}</h2>
              <p className="mt-1 text-xs text-muted">{fmtDate(m.createdAt)}</p>
              <p className="mt-3 whitespace-pre-wrap break-words rounded-xl border border-rose bg-white px-3 py-2 text-sm text-ink-2">
                <LinkedText text={m.text} />
              </p>
              {m.error ? <p className="mt-2 text-xs text-danger">Error: {m.error}</p> : null}
            </Card>
          ))
        )}
      </div>
    </Shell>
  );
}
