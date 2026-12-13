# ShipIt

One shipment, one digital platform. LogiTHON 3.0, Problem Statement 1.

Each export shipment gets a shared room where the exporter, freight forwarder,
customs broker (CHA) and transporter work from one timeline, one set of
documents and one chat. AI agents nudge overdue work, audit documents and
score risk.

## Run it locally (no accounts needed)

Requirements: Node 20+, pnpm, MongoDB (`mongod`).

```bash
pnpm install
cp .env.example .env.local      # then set SESSION_SECRET, CRON_SECRET, DEMO_PASSWORD
pnpm db:start                   # local MongoDB with data in ./.data/db (separate terminal)
pnpm seed                       # demo users, 4 shipments, documents (prints the demo password)
pnpm dev                        # http://localhost:3000
```

Sign in at `/login` with a seeded email (for example `asha@ashaexports.in`)
and the demo password. With `DEMO_LOGIN=on` a click-to-sign-in picker also
appears; keep it off on any public deployment.

Everything works offline. Each external service switches on when its env vars
are set (see `.env.example`):

| Service | Local default | Hosted |
| --- | --- | --- |
| Database | local `mongod` | MongoDB Atlas (`MONGODB_URI`) |
| Sign-in | email + password (scrypt) | Supabase Auth |
| File storage | MongoDB GridFS, with legacy disk reads | Supabase Storage (private bucket) or GridFS |
| Realtime | in-process events + SSE | Supabase Realtime Broadcast or foreground polling |
| Email | outbox at `/dev/outbox` | Resend |
| AI agents | rules | Gemini API (`GEMINI_API_KEY`, optional `GEMINI_MODEL`) or Anthropic API (`ANTHROPIC_API_KEY` + `ANTHROPIC_MODEL`) |
| Map tiles | OpenStreetMap | `NEXT_PUBLIC_MAP_TILE_URL` |

To enable free-form `@gemini` replies in shipment chat, get a key in
[Google AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY`
in the project's private `.env.local` file. Restart the server, then send
`@gemini hello` or ask it about a shipment. For a hosted copy, set the key in
that deployment's server environment and redeploy. Keep the key out of source
control and browser code. `.env.local` takes precedence over `.env` locally.

The default model is Gemini 3.5 Flash-Lite. Set `GEMINI_MODEL` to use another
supported model. Without a key, chat can still answer greetings and common
shipment questions using the room data. Enabling a hosted model sends agent
inputs to that provider, including PDFs or images submitted for document extraction.

## MongoDB on Vercel

Each server process shares one MongoDB client. Each server pool allows five
application connections and retires idle sockets after 30 seconds. Atlas
also counts monitoring connections and other processes. Look for the client
name `ShipIt` when comparing connection counts with application traffic.

On first use, one process initializes the indexes. Later processes read
the completion record in `schema_migrations`. Bump `INDEX_VERSION` in
`src/lib/db.ts` when changing index definitions or to reapply them after
an incomplete database restore. A failed setup can retry on the next start.
An interrupted setup can be reclaimed after 60 seconds.

## Demo data

| Shipment | State |
| --- | --- |
| SHP-2026-0041 | On track, customs cleared |
| SHP-2026-0042 | Invoice says 1,250 kg gross, packing list 1,180 kg; the Auditor flags it. Overdue pickup task. |
| SHP-2026-0043 | Cutoff in under a day, customs not cleared, CHA task overdue (amber) |
| SHP-2026-0044 | Waiting on booking, two forwarder quotes to compare |

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js |
| `pnpm test` | Unit and integration tests (integration tests use throwaway local databases) |
| `pnpm typecheck` / `pnpm lint` | TypeScript and ESLint |
| `pnpm seed` | Reset the local demo database |
| `pnpm tick` | Run the agents once (the 30-minute cron) |
| `pnpm digest` | Send the daily next-steps email once |

GitHub Actions call `/api/agents/tick` every 30 minutes and `/api/cron/digest`
daily (repository secrets `APP_URL`, `CRON_SECRET`).

## How it fits together

- `src/lib/ops.ts`: every write goes through here; each write is audited
  (append-only), published to the room in realtime, and wakes the agents
  after the response is sent.
- `src/lib/access.ts`: the one access check (`requireMember`) and NFR-07
  redaction (invoice value: exporter, CHA, admin; freight rate: exporter,
  forwarder, admin).
- `src/lib/flows.ts`: who does what and in which order (milestone order,
  document gates, upload rights, each role's next steps).
- `src/agents/`: Coordinator, Document Auditor, Risk agent and Ask ShipIt.
  Rules decide outcomes; the AI model only extracts and words things.
- `src/app/s/[id]`: the shipment room. `src/app/dashboard`: inbox and shipments.

## Features

- Shared room per shipment: 8-milestone timeline, documents with versions and
  approval, tasks, issues, chat, activity log, live updates.
- Role-specific next steps in the room and a cross-shipment inbox.
- Magic links (72 h) for partners; passwords with lockout, rate limits and
  single-use reset links.
- Document Auditor: flags invoice vs packing list mismatches; when a corrected
  document's fields are confirmed it closes the mismatch itself.
- Freight quotes: forwarders quote while booking is open; the exporter accepts
  one, which sets the freight rate.
- Route map with an estimated ETA (straight-line view, not live tracking).
- Notifications bell and a daily digest email.
- Admin page: locked accounts, sign-in failures, agent errors.
