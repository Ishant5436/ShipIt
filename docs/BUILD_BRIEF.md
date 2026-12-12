# ShipIt build brief (shared by every contributor)

ShipIt is the LogiTHON 3.0 Problem Statement 1 entry: "One shipment, one digital
platform". Each export shipment gets a shared room where the exporter, freight
forwarder, customs broker (CHA) and transporter work from one timeline, one set
of documents and one chat, while AI agents nudge, audit and score risk.

Repo: `/Users/ishantpanchal/Documents/ShipIt` (Next.js 16 App Router, TypeScript,
Tailwind v4, pnpm). Local MongoDB is running on 127.0.0.1:27017.

## Hard rules for this repo (hooks will reject violations)

1. **First write of every new file is rejected once by a "Fact-Forcing Gate"
   hook.** State in one line who imports the file, what it does, any data
   shape, and the user's instruction ("in this folder you will build the entire
   project"), then retry the identical write. Tip: first write a one-line
   placeholder such as `export {};`, then write the real content.
2. **ASCII only** in every file: no em dashes, curly quotes, arrows, the
   section sign, emoji. Use `-`, `"`, `->`.
3. A content filter rejects any file containing: the brand name of the AI
   vendor's model family (refer to it as "the AI model"), the three-letter
   abbreviation for large language models, a type assertion to the `any` type,
   TypeScript ignore directives, a catch block with an empty body, "TODO
   implement" comments, and marketing filler adverbs. Write plain, specific text.
4. Next 16 differs from older versions: route `params` are Promises
   (`const { id } = await params`), `cookies()` is async, `middleware` is now
   `proxy` (we do not use it). Read `node_modules/next/dist/docs/` before using
   an API you are unsure of.
5. Do **not** edit `package.json`, anything in `src/lib/`, `src/components/ui.tsx`,
   `src/components/realtime.tsx`, `src/app/layout.tsx`, `src/app/globals.css`,
   or files owned by another contributor. If you need a shared change, say so
   in your final report instead.
6. Do not run `pnpm build` or `pnpm dev` (others share `.next`). Verify with
   `npx tsc --noEmit` and `npx eslint <your paths>`.

## Foundation you build on (read these files first)

- `src/lib/types.ts` - zod schemas and types for every collection, `ROLES`,
  `MILESTONES` (8 fixed), `DOC_TYPES`, `EXTRACTED_FIELDS`, `ROLE_LABEL`, `DOC_LABEL`.
- `src/lib/db.ts` - `cols()` returns typed collections: users, shipments,
  members, magicLinks, documents, versions, milestones, tasks, issues,
  messages, audit, quotes, outbox. `_id` is always a string UUID (`newId()`).
- `src/lib/access.ts` - **the only access check**: `requireUser()`,
  `requireMember(shipmentId, allowedRoles?)` returning
  `{ user, session, member, role, shipment }`; `HttpError`; `errorResponse(err)`
  for route handlers; NFR-07 helpers `redactShipment`, `redactVersion`, `canSee`,
  `scrubRestricted`; magic links `issueMagicLink`, `resolveMagicLink`.
- `src/lib/auth.ts` - `getSessionUser()`, `startSession(userId)`,
  `startScopedSession(userId, shipmentId, expiresAt)`, `endSession()`.
- `src/lib/ops.ts` - **every write goes through here** (it audits, publishes a
  realtime hint and dispatches agents): `createShipment`, `invitePartner`,
  `completeMilestone`, `uploadDocument`, `decideVersion`, `saveExtraction`,
  `createTask`, `completeTask`, `recordNudge`, `markEscalated`, `postMessage`,
  `flagIssue`, `resolveIssue`, `decideProposedChange`, `setHealth`,
  `gatherHealthInput`, `userActor`, `dispatch`.
- `src/lib/health.ts` - pure `computeHealth(input)`.
- `src/lib/storage.ts` - `getObject(key)` returns `{bytes}` (local) or `{url}` (Supabase).
- `src/lib/env.ts` - `env`, `modes` (`modes.ai`, `modes.supabaseAuth`, ...).
- `src/components/realtime.tsx` - client hook `useRoomEvents(shipmentId | "*", cb)`.
  Events are hints with no data; on an event, refetch through the API.
- `src/components/ui.tsx` - design primitives (below).
- `src/agents/ask.ts` - `askShipIt(ctx, question)` returns `{ answer, mode }`.

Route handler pattern:

```ts
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireMember(id, ["exporter"]);
    const body = Schema.parse(await req.json());
    const result = await someOp(ctx, body);
    return Response.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) return Response.json({ error: err.issues[0]?.message }, { status: 400 });
    return errorResponse(err);
  }
}
```

## Roles and permissions

- exporter: creates shipments, invites partners, approves documents and
  agent-proposed changes, can complete any milestone or task.
- forwarder, cha, transporter: complete milestones they own (see `MILESTONES[].owner`),
  upload documents, complete their tasks, chat.
- admin: sees everything.
- NFR-07: invoice value visible to exporter, cha, admin; freight rate to exporter,
  forwarder, admin. Always send `redactShipment(shipment, role)` and
  `redactVersion(v, role)` to the client, never the raw document.

## Design system (from the pitch deck; follow it everywhere)

- Cream page (`bg-cream`), paper cards (`bg-paper`, `border-rose`, `rounded-2xl`),
  navy ink text (`text-ink`, `text-ink-2`, `text-muted`), signal red (`text-brand`,
  `bg-brand`), status colours `ok` (green) and `warn` (amber).
- Headings use `Display` (serif, `font-display`) with one or two accent words in
  `<Accent>` (red italic), e.g. `One shipment. One intelligent <Accent>workflow.</Accent>`.
- Section labels: `<SectionLabel index="02">Timeline</SectionLabel>` (spaced red caps + thin rule).
- Buttons: `Button` / `ButtonLink` (pill shaped; variants primary, secondary, ghost, danger).
- `Pill`, `HealthBadge`, `Card`, `CardTitle`, `Field`, `Input`, `Select`,
  `Textarea`, `AppBar` (wordmark top right), `EmptyState`, `Stripes` (diagonal
  motif, use once per page as decoration), `fmtDate`, `fmtMoney`.
- Mobile first: the transporter uses the room on a 360 px phone via a magic
  link. Tap targets at least 40 px; no horizontal scroll at 360 px.
- Icons: `lucide-react`.
- Generous whitespace, few borders, no gradients or heavy shadows.

## Demo data (seeded later by `pnpm seed`)

Users: Asha Mehta (exporter, asha@ashaexports.in), Farhan Shaikh (forwarder,
farhan@bluewave.in), Kavita Rao (cha, kavita@raocustoms.in), Ravi Kumar
(transporter, ravi@kumartransport.in), Admin (admin@shipit.dev).
Shipments: SHP-2026-0042 (Nhava Sheva -> Rotterdam, planted gross weight mismatch
1,250 kg on the invoice vs 1,180 kg on the packing list, an overdue transporter
task), SHP-2026-0043 (amber: cutoff in under a day, customs not cleared),
SHP-2026-0041 (green).
