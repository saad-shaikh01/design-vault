# Client Studio V3 — product plan and implementation plan

Audience: an autonomous Claude Code session running in a cloud environment with no access to the owner's machine. Read this file, `AGENTS.md`, `HANDOFF.md`, `docs/CLIENT-STUDIO.md` and `docs/studio-v3/PROGRESS.md` before editing. Update PROGRESS.md at the end of every session.

Scope: Client Studio only (`app/studio`, `app/api/studio`, `lib/studio`, new routes and tests). Do **not** create, redesign or modify any template under `templates/`, any capture, any template status. This is tooling work.

This repo uses a Next.js version with breaking changes. Read the relevant page in `node_modules/next/dist/docs/` before writing routing, route handlers, instrumentation or caching code.

---

## 1. Where Studio is today (verified from code)

- Storage: `lib/studio/store.ts`, `node:sqlite` (`DatabaseSync`), tables `studio_settings`, `usage_month`, `leads(id, rev, token, body JSON)`, `assets`, `counters`. Whole lead is one JSON blob. No columns to filter or sort on, so any list must load everything.
- API: one action-style handler `app/api/studio/route.ts` (333 lines).
- UI: one client file `app/studio/page.tsx` (1,341 lines) plus `integrations.tsx` and `studio.css`. Stages: New, Qualified, Demo ready, Contacted, Interested, Meeting, Proposal, Won, Delivered, Lost.
- Outreach: `lib/studio/outreach.ts` only generates text drafts per channel (Email, Follow-up, Instagram, LinkedIn, WhatsApp, Call, Video). Nothing is sent. The operator records sends by hand. Opt-outs revoke the pitch and suppress drafts.
- Auth: single `owner` HTTP Basic login from `STUDIO_PASSWORD` (proxy.ts).
- Needs a persistent filesystem and one Next.js instance. It cannot run on Vercel serverless.

## 2. Goals of V3

1. Work a prospect end to end with minimal clicks: find, qualify, build demo, send, follow up, track reply, close.
2. One-click outreach by **Email and WhatsApp**, with follow-ups prepared and scheduled automatically.
3. Real list management: server-side pagination, search, filters, sorting, saved views, bulk actions.
4. A dashboard that tells the owner what to do today.
5. Stays safe to operate: consent, opt-out, rate limits, no accidental mass-send.

Non-goals for V3: multi-user roles, billing, Instagram/LinkedIn automation (draft-only stays), AI that sends without approval.

## 3. Outreach rules that shape the design (do not skip)

Automation is allowed. Unattended cold blasting is not built, because it gets the sending domain and WhatsApp number banned and can be illegal.

**Email**
- Send through a provider adapter: SMTP (works with the owner's own mailbox or any SMTP) and Resend (HTTP). Interface below. Default is the Mock adapter.
- Every email carries a working unsubscribe link `/u/[token]` plus `List-Unsubscribe` and `List-Unsubscribe-Post` headers, the sender identity and a postal address from settings. Block sending when these settings are empty.
- Suppression list is checked at send time, not only at draft time.
- Daily cap with a warm-up ramp (default 10, 15, 20, 30, 40 per day, owner-configurable, hard max 100), per-domain cap, send window in the lead's timezone, random 45–150 s gap between messages.
- Basic address hygiene: syntax, MX lookup, role-address warning (info@, admin@), skip duplicates.
- Bounces and complaints: optional webhook for Resend; for SMTP the owner marks bounced manually. A hard bounce auto-suppresses.

**WhatsApp**
- Unsolicited business-initiated messages through the WhatsApp Business Platform are against its policy unless the person opted in and an approved template is used. Automating a personal number also gets it banned.
- Therefore the default WhatsApp mode is **assisted one-click**: a "Send on WhatsApp" button opens `https://wa.me/<number>?text=<encoded message>` (WhatsApp Web or app) with the draft filled in. The owner presses Send there; Studio then records the send. No automation, no ban risk.
- Optional **Cloud API adapter**, behind `WHATSAPP_MODE=cloud`, only for leads flagged `optIn=true` or who replied first. Uses pre-approved template names configured in settings. Off by default. Build it against a mock; never call the real API from tests.

**Global**
- Nothing sends without an explicit owner action: either "Send" on one message, or "Approve and schedule" on a batch. Batches show the exact recipient list and caps before confirming.
- Opt-out words ("stop", "unsubscribe", "no thanks") logged on a reply move the lead to Suppressed and cancel its scheduled messages.
- All sends and policy decisions are written to an append-only `send_log`.
- Remind the owner in the UI that local law (CAN-SPAM, GDPR/PECR, local telemarketing rules) applies. Do not present legal advice.

## 4. Information architecture (new routes)

Replace the single-page tab UI with routes under `/studio`:

| Route | Purpose |
|---|---|
| `/studio` | **Dashboard**: Today queue, funnel, due follow-ups, replies waiting, send caps used, quick add |
| `/studio/leads` | Table + board of leads with pagination, filters, saved views, bulk actions |
| `/studio/leads/[id]` | Lead workspace: profile, audit, website draft, outreach timeline, notes, tasks |
| `/studio/outbox` | Drafts awaiting approval, scheduled, sent, failed |
| `/studio/sequences` | Sequence builder (steps, delays, channel, template) |
| `/studio/templates` | Message templates with variables and preview |
| `/studio/inbox` | Replies and manual reply logging |
| `/studio/analytics` | Funnel, send/reply/meeting rates by sequence, template, industry |
| `/studio/settings` | Sender identity, address, provider keys status, caps, send windows, suppression list, backup |
| `/studio/discover`, `/studio/add` | Existing discover and add-leads flows, moved |
| `/u/[token]` | Public unsubscribe page |
| `/p/[token]` | Existing pitch link (unchanged) |

Use the existing shadcn components in `app/components/ui`. Keep the DesignVault dark sidebar. Apply AGENTS.md interaction rules to every control: styled dropdowns (no raw OS menus), keyboard, Escape, outside-click dismissal, focus states, accessible names, brief interruptible motion, reduced motion respected.

## 5. Data model changes

Add a migration runner (`schema_version` in `studio_settings`). Migrations are idempotent and run on `db()`. Never drop existing columns or rewrite `leads.body`; existing data must keep working. Back up the database file before the first migration (copy to `studio.sqlite.bak-<version>`).

New/extended tables:

- `leads_index(id PK, name, industry, city, stage, state, score, source, email, phone, has_email, has_phone, tags, owner_note, last_activity, next_action_at, suppressed, updated_at)` — denormalised from `body`, rewritten inside the same transaction whenever a lead is saved. Add indexes on `stage`, `industry`, `city`, `score`, `next_action_at`, `updated_at`, and an FTS5 table `leads_fts(name, industry, city, services, notes)` if `node:sqlite` has FTS5, otherwise `LIKE` search on a normalised column. A `rebuild-index` script backfills from `body`.
- `messages(id, lead_id, channel, kind[first|followup|reply|manual], subject, body, status[draft|approved|scheduled|sending|sent|failed|cancelled|replied], scheduled_at, sent_at, provider, provider_id, error, sequence_id, step, template_id, created_at)`.
- `templates(id, name, channel, subject, body, kind, active, updated_at)`.
- `sequences(id, name, active)` and `sequence_steps(id, sequence_id, position, channel, delay_days, template_id, condition[no_reply|always])`; `lead_sequences(lead_id, sequence_id, step, started_at, status)`.
- `suppression(key PK, kind[email|phone|domain], reason, created_at)`.
- `send_log(id, ts, lead_id, message_id, channel, action, detail)` append-only.
- `activity(id, lead_id, ts, type, detail)` for the timeline.
- `tasks(id, lead_id, due_at, title, done)`.
- `saved_views(id, name, query JSON)`.

Template variables: `{{contact}}`, `{{business}}`, `{{city}}`, `{{industry}}`, `{{pitch_link}}`, `{{finding}}`, `{{sender}}`, `{{unsubscribe_link}}`. Unknown variable = validation error, not blank text.

## 6. Provider interface (adapters)

```ts
interface ChannelAdapter {
  id: "email-smtp" | "email-resend" | "whatsapp-assisted" | "whatsapp-cloud" | "mock";
  channel: "email" | "whatsapp";
  validate(lead: Lead): { ok: true } | { ok: false; reason: string };
  send(msg: Message, ctx: SendContext): Promise<{ providerId: string }>;  // assisted mode returns a wa.me url instead
}
```

A single `dispatch(messageId)` function runs the guards in order: not suppressed, not blocked, link not expired, caps, send window, settings complete, then calls the adapter, then writes `messages`, `send_log`, `activity`, lead stage (`Demo ready` to `Contacted`). The Mock adapter writes to an in-memory/outbox file and is used by all tests and by default in dev.

## 7. Lead list behaviour (the pagination and filter spec)

- Server-side, 25/50/100 per page, URL-synced (`?page=2&size=50&stage=Qualified&industry=...&sort=score:desc`). Back/forward and refresh keep state.
- Search: name, city, industry, email, phone, services.
- Filters (multi-select, styled dropdowns): stage, website state, industry, city, score range, source, has email, has phone, channel status (never contacted, drafted, scheduled, sent, replied), follow-up due (overdue, today, this week), suppressed, tag.
- Sort: score, name, last activity, next action, created.
- Views: Table and Board (board shows counts per stage, drag between stages with undo toast). Column picker.
- Saved views and a few defaults: "Hot (score ≥ 70, not contacted)", "Follow-ups due", "Replied".
- Bulk actions on selected or on all matching the filter: set stage, add tag, add to sequence, generate drafts, approve and schedule, export CSV, suppress. Destructive/outbound actions require a confirm dialog that states the count.
- Immediate feedback when filters change: skeleton/row transition under 200 ms, interruptible, focus kept on the control. Empty and error states designed, not blank.
- Performance budget: list endpoint under 100 ms at 10,000 leads on the index table.

## 8. Dashboard content

- **Today queue** (the main thing): items grouped as Send now (approved and due), Follow-ups due, Replies to answer, Demos to finish, Tasks due. Each row has the one-click action.
- Cards: leads by stage (funnel), messages sent today vs cap (email, WhatsApp), reply rate 7/30 days, meetings, proposals, won.
- Warnings: settings incomplete, provider in mock mode, expiring pitch links, bounce spike.
- Quick add lead and CSV import entry.

## 9. Phases (each is one or two cloud sessions; one PR per phase)

Branch naming: `studio-v3/<phase-id>`. Base each branch on the previous merged phase. Never force-push. Open a PR when the phase's acceptance checks pass; do not merge it yourself.

**P0 — Foundations (no UI change)**
- Migration runner, `leads_index`, rebuild script, backup-before-migrate.
- Split `app/api/studio/route.ts` into per-domain handlers (`leads`, `outreach`, `settings`, `usage`) under `lib/studio/api/`, keeping the same URL and action contract so the current UI keeps working.
- Add Vitest coverage for store, migration, index sync, and a fixture generator `scripts/studio/seed.ts --count 5000`.
- Accept: all existing tests pass (`npm test`, `npm run test:studio`), seed 5,000 leads, rebuild index in under 10 s, old database opens and upgrades without data loss (test with a fixture db).

**P1 — Leads list API and UI**
- `GET /api/studio/leads` with the query spec in section 7, filters, sort, cursor-or-page, totals, facet counts.
- `/studio/leads` page: table, filter bar, pagination, saved views, bulk select, CSV export.
- Accept: unit tests for each filter and sort; Playwright test covering filter, URL restore, pagination, keyboard use of dropdowns, bulk select; 10,000-lead performance check.

**P2 — Shell, dashboard and lead workspace**
- New layout with the routes in section 4 (move existing pages, keep old behaviour). Split `page.tsx` into route components.
- Dashboard with Today queue and cards (data can use P1 index plus `next_action_at`).
- Lead workspace with timeline (`activity`), notes, tasks.
- Accept: every previously available Studio action is still reachable; widths 320, 768, 1440, 1920, 2560 have no overflow; Playwright smoke through all routes; reduced-motion run.

**P3 — Messaging core (mock only)**
- `templates`, `messages`, variable engine, validation, preview.
- Outbox page: draft, edit, approve, schedule, cancel. Suppression list and unsubscribe endpoint `/u/[token]`. `send_log`.
- `dispatch()` with all guards and the Mock adapter. Convert `outreach.ts` drafts into default templates.
- Accept: tests prove no message reaches an adapter when the lead is suppressed, expired, capped, outside the send window or settings incomplete; opt-out cancels scheduled messages; log entries written.

**P4 — Email sending**
- SMTP (nodemailer) and Resend adapters, headers, plain-text plus HTML, footer, address hygiene (MX lookup behind an injectable resolver), caps and warm-up ramp, spacing, send window by timezone.
- Settings page for identity, postal address, provider selection, "send test email to myself".
- Accept: integration tests against a local SMTP sink (e.g. `smtp-server` in dev dependencies) check headers, unsubscribe link, caps and ramp. No real network in tests. Secrets stay server-side only.

**P5 — WhatsApp**
- Assisted mode: phone normalisation to E.164 (default country in settings), `wa.me` link builder, "Send on WhatsApp" button that opens the link and prompts "Mark as sent".
- Optional Cloud API adapter behind `WHATSAPP_MODE=cloud`, opt-in flag on leads, approved-template mapping, mock tests only.
- Accept: link builder tests (encoding, long text, invalid numbers), opt-in gating test for cloud mode, UI makes clear which mode is active.

**P6 — Sequences and follow-ups**
- Sequence builder UI, default sequence "Demo outreach": Day 0 email, Day 2 WhatsApp assisted, Day 5 follow-up email, Day 10 last note. Conditions: skip steps once the lead replied, is suppressed or moved to a closed stage.
- Worker: `npm run studio:worker` (Node loop every 60 s, single-flight lock in SQLite). It schedules due steps into `messages` as `scheduled` for emails, and as Today-queue tasks for WhatsApp-assisted steps. It never sends unapproved messages: the owner approves a sequence once per batch, not per message.
- Accept: time-travel tests with an injectable clock cover delays, quiet hours, weekends toggle, reply cancellation, restart safety (no double send after a crash).

**P7 — Replies and inbox**
- Manual "Log reply" (channel, text, outcome). Opt-out phrase detection suggests suppression and asks for confirmation. Auto-move stage on outcome (Interested, Meeting, Lost).
- Optional IMAP reader (read-only, off by default) to match replies by `In-Reply-To`/address. Mock-tested.
- Accept: reply cancels remaining sequence steps; suppression suggestions work; timeline shows the thread.

**P8 — Analytics and data safety**
- Funnel, send/reply/meeting rates by sequence, template, industry and channel. Export CSV.
- Settings: backup now (download SQLite snapshot via `VACUUM INTO`), restore instructions, suppression import/export.
- Accept: numbers reconcile with `messages` and `send_log` in tests.

**P9 — Deployment and hardening**
- `Dockerfile` (Node 24) and `docker-compose.yml` with a persistent volume for `STUDIO_DIR`, health endpoint, worker as a second process, `docs/studio-v3/DEPLOY.md` for a small VPS behind HTTPS. State clearly that Vercel is not supported for Studio.
- Security pass: run the `security-review` skill; check CSRF on mutating routes, rate limiting on `/u/*` and `/p/*`, header injection in email fields, SSRF in audit code, secrets never logged.
- Accept: clean `docker compose up` runs the dashboard with seed data, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:studio` and the new Studio Playwright suites pass.

Order is fixed because later phases depend on earlier ones: P0 → P1 → P2 → P3 → P4/P5 (independent) → P6 → P7 → P8 → P9.

## 10. Rules for the cloud environment

- Use Node 24 (`node:sqlite` is required). If the image has an older Node, install 24 first. Run `npm ci`.
- There are no provider keys and no outbound network to Google, WhatsApp or SMTP servers. Develop against mocks and local sinks. Never hard-code or commit a secret; `.env.local` is gitignored.
- Install Chromium for browser tests with `npx playwright install chromium` and set `CHROMIUM_PATH` only if needed.
- Do not read all docs each session. Read this plan, PROGRESS.md and only the files of the current phase. Keep command output short (`| tail -30`). Do not regenerate captures or touch templates.
- Test the changed path first, then the full suite once before opening the PR.
- Commit in small steps with clear messages. Open a PR per phase with: what changed, test results, anything not verified (for example real Gmail delivery, real WhatsApp), and screenshots of new screens at 1440 and 390 px.
- If a requirement here is impossible or conflicts with the code, write the conflict in PROGRESS.md under "Open questions", choose the safest option and continue. Do not stop to ask unless the safe option would lose data.
- Update PROGRESS.md and add a short Client Studio V3 entry to HANDOFF.md at the end of each phase.

## 11. What the owner must do later (cannot be done in the cloud)

- Choose hosting (small VPS with a persistent disk), set `STUDIO_PASSWORD`, sender identity and postal address.
- Create an email sending domain with SPF, DKIM and DMARC, or use a provider; add SMTP or Resend credentials.
- Decide on WhatsApp mode (assisted is ready by default).
- Test with 5 of their own addresses and numbers before any real prospect.

## 12. Kickoff prompt for the cloud session

> Read docs/studio-v3/PLAN.md and docs/studio-v3/PROGRESS.md. Implement the first phase that is not marked done, on branch `studio-v3/<phase-id>`. Follow the rules in section 10. When the phase's acceptance checks pass, push the branch, open a pull request, update PROGRESS.md and HANDOFF.md, then stop and summarise results and unverified items.

---

## 13. Extended roadmap (P10–P18)

Do these after P9, or earlier where a dependency is noted. Same rules as section 10: one branch and PR per phase, mock external services, no secrets, update PROGRESS.md. Every feature that talks to a third party sits behind the adapter pattern from section 6 and is off until configured.

**P10 — Lead sourcing and enrichment** (after P1)
- Scheduled discovery: saved searches (industry + city) that run weekly and add only new, non-duplicate leads to a "Review" stage. Respect the existing usage caps and Places quotas.
- Website enrichment: fetch the prospect's own public pages (home, contact, about) with the existing SSRF-safe HTTP helper to extract email, phone, social links, WhatsApp link, address, opening hours. Store the source URL for each fact. Never scrape gated or login pages, honour robots.txt, rate limit per host.
- Site diagnosis tags: no HTTPS, no mobile viewport, slow (PageSpeed/local Lighthouse), outdated builder (WordPress theme age, Wix, Blogger), no contact form, no booking button, broken links. Tags feed lead score and the pitch's first line.
- Configurable lead scoring: owner edits weights in settings; score explanation visible on the lead ("+20 no website, +10 4.5★ rating, −15 no contact info").
- Duplicate merge screen (existing duplicate detection plus manual merge keeping the activity of both).
- Import from CSV with column mapping UI, preview, and error report; Google Sheets import via exported CSV link only.
- Accept: enrichment tests use recorded HTML fixtures; scoring is unit-tested; scheduled discovery uses an injectable clock.

**P11 — Pitch page and demo hosting** (after P3)
- Pitch link analytics: first open, repeat opens, time on page, which section viewed, with a notification to the owner when a prospect opens the link (counts are not unique people, label them so).
- Before/after block: screenshot of the current site next to the concept. Optional short walkthrough video upload (stored locally, size capped) or external video URL.
- Booking: owner sets a calendar link (Cal.com, Calendly, Google Appointment) shown as the primary action on the pitch.
- Per-prospect demo deploy: `npm run demo -- --lead <id>` exports the static site and a Vercel/Cloudflare adapter publishes it to a unique subdomain with `noindex` and an expiry date. Deploy provider is configurable and mocked in tests. Pitch pages never contain fabricated reviews, awards, prices or claims; the generator must fail if it finds them.
- Link controls: expiry, revoke, password option, "request changes" and "accept" buttons (existing) shown in the lead timeline.
- Accept: tracking endpoint tests (bots ignored by user-agent, repeated opens deduplicated per minute), noindex headers verified.

**P12 — Notifications and Today digest** (after P3)
- Owner alerts: email, Telegram bot, and browser notification for: pitch opened, reply logged, follow-up due, send failed, cap reached. Quiet hours setting.
- Daily digest at a chosen time: today's sends, follow-ups due, hot leads, tasks.
- In-app notification centre with read/unread and per-type toggles.
- Accept: notification dispatcher unit tests with mock transports; no alert contains lead contact details in a push title.

**P13 — AI assistance** (after P3, uses the existing provider layer and usage caps)
- First-line personalisation from the audit finding and services; three subject-line variants; tone options (formal, friendly, short); Urdu, English and mixed-language templates.
- Reply classifier: interested, question, not now, not interested, opt-out, out-of-office. It only suggests; the owner confirms. Opt-out suggestion is always shown first.
- Suggested reply drafts and objection-handling snippets ("we already have a website", "too expensive", "send details").
- Audit summary in plain language for the owner and a client-safe version for the pitch.
- Best-time-to-send suggestion from the owner's own past reply data; plain heuristics until there is enough data.
- Every AI call shows estimated cost, counts toward monthly caps, and works with local Ollama. Only the minimum lead fields go into prompts (existing rule).
- Accept: provider mocks; prompt-input tests prove that email, phone and private notes are never sent to a provider.

**P14 — Proposals, packages and invoices** (after P2)
- Package builder (Starter, Business, Premium, custom add-ons, monthly maintenance) with scope text, timeline and price; proposal page and PDF generated from a lead.
- Proposal status: sent, viewed, accepted, declined, expired; link reuses the pitch bearer-link model.
- Invoices and payment records: manual "mark paid", payment link field (Stripe, Payoneer, bank details, local wallets), deposit and milestones, recurring maintenance reminders, currency and tax settings. Studio does not process cards itself.
- Contract template with e-acceptance lite (checkbox, name, timestamp, IP) clearly labelled as not a legal e-signature.
- Revenue view: pipeline value, won revenue, average deal size, time to close.
- Accept: PDF snapshot tests, totals and tax rounding tests, status transitions tested.

**P15 — Delivery and client portal** (after P14)
- Won leads become Projects: brief form, asset upload checklist (logo, photos, text, domain access), milestones, revision requests with a cap per package, approvals.
- Client portal link (bearer, expiring) showing progress, files to provide, preview URL, invoices.
- Handover checklist: domain and DNS, analytics, contact form routing, backups, credentials handed over safely (never stored in plain text; store only "provided" status).
- Testimonial request after delivery, review link, referral tracking (existing client refers a new lead, source = referral).
- Accept: portal access control tests (token scope, expiry, revoke), upload size and type limits.

**P16 — CRM depth** (after P2)
- Multiple contacts per business with roles, best channel and timezone per contact.
- Custom fields and tags with colours; tag filters feed section 7 filters.
- Tasks and reminders with calendar view; meeting log; call log with outcome and one-click `tel:` link; call script panel using the generated "Call" draft.
- Unified timeline per lead: messages in both directions, notes, status changes, pitch views, tasks, payments.
- Assisted Instagram and LinkedIn: copy-to-clipboard message and open-profile button, then "Mark as sent". No automation of those platforms.
- Lead sources ROI: leads, replies, meetings, wins and revenue per source, industry, city, template and sequence.
- Accept: merge/permission tests; timeline ordering tests.

**P17 — Compliance and data rights** (any time after P3)
- Consent and source record per lead (where the contact data came from, lawful-basis note, date).
- "Export everything about this lead" and "Erase this lead" (keeps only a hashed suppression entry so they are not re-added).
- Do-not-contact import (CSV of emails, phones, domains), automatic check on import and discovery.
- Per-country quiet hours and message-footer presets; a pre-send checklist modal for the first batch of each new sequence.
- Retention setting: auto-delete lost leads after N days unless a task is open.
- Accept: erase test removes data from all tables, including `messages`, `activity`, `assets`, and leaves only the suppression hash.

**P18 — Platform, integrations and team** (last)
- Webhooks out (lead created, stage changed, reply, won) and a read-only API with scoped API keys so n8n, Zapier or Make can connect. Webhook delivery has retries and a signed header.
- Scheduled off-site backup (S3-compatible or local path) with restore test.
- PWA install and a mobile-first Today queue so the owner can work from a phone.
- Optional second and third user with roles (owner, sales, viewer) and an audit log. Requires replacing the single Basic-auth login with sessions; do this only after the owner confirms they need teammates.
- Light and dark theme, saved table density, keyboard shortcuts (`g` then `l` for leads, `/` search, `a` approve), command palette.
- Accept: webhook signature tests, API scope tests, session auth tests with CSRF protection.

### Dependency order

```
P0 → P1 → P2 → P3 → P4, P5 → P6 → P7 → P8 → P9
        ↘ P10          ↘ P11, P12, P13
                P2 → P14 → P15
                P2 → P16
                P3 → P17
                P9 → P18
```

### Quality bar for all phases

- A feature is done only when its empty, loading, error and permission states exist and are tested, and when its controls meet the AGENTS.md interaction rules (styled dropdowns, keyboard, Escape, outside click, accessible names, reduced motion).
- Every new setting has a default, validation, and an explanation in the UI.
- Every outbound or destructive action has a confirmation that states the exact count and recipients.
- Every phase ends with the commands in section 10, a PROGRESS.md update, and a list of anything that could not be verified without real accounts.

---

## 14. Track T — cheaper template production (independent of Studio phases)

Goal: producing a template or a client demo should cost a fraction of the tokens it costs now, without lowering quality. Run these in parallel with the Studio phases, as separate branches `tooling/<id>` and PRs. This is **tooling work**: never create, redesign or restyle a template, and never change a template's id, status, captures or assets (AGENTS.md).

### Measured problem (from local session logs, one large template session)

- About 37 million tokens were cache reads: the long conversation was re-read on every turn. This is the dominant cost.
- About 415 thousand tokens were model output: whole pages, DESIGN.md and MOTION.md written from scratch.
- All tool results together were about 60 thousand tokens. Web research was about 2.6 thousand. Research is not the main cost.
- 44 screenshots and long command output add to context for every later turn.

So the savings come from shorter sessions, less writing by the model, and fewer round-trips, not from skipping research.

### Principles

1. The model decides and writes only what needs judgement: layout, copy direction, section code, motion intent.
2. Scripts do everything mechanical: token extraction, asset manifests, doc skeletons, validation, checks, captures, export, handoff text.
3. Each session has one job (research, build, polish, or verify) and starts from files, not from a long chat history.
4. Scripts print short summaries and write full detail to files; only failures are shown to the model.

### T0 — Conventions and production modes (do first)

- Write `docs/PRODUCTION-MODES.md` and add a short pointer in AGENTS.md. Do not remove or weaken any existing rule except the one the owner explicitly relaxed below. Modes:
  - **Full mode (default for every new vault template).** Same quality process as today: art direction and tokens per template, multi-page structure, motion with reduced motion verified live, interaction and wide-screen review, widths 320 to 2560 px, captures, standalone export, AI pack, HANDOFF update, comparison against the closest vault entries.
  - **Full mode, no external research (owner-selectable switch, `research: none`).** The owner has decided that the agent does not need to browse competitor sites for every template. In this switch the agent skips the 5–10 site research and the gallery/Pinterest step, and designs from its own judgement: it still identifies buyer, market, business model, objection and primary action, still maps each page and section to a customer question, still compares its plan with the closest vault entries and documents structural differences, and still rewrites a plan that only changes branding. DESIGN.md records `Research: none (owner decision)`, the reasoning behind each decision, and that nothing was copied from any reference. No licensing is inferred. Everything after the planning step is unchanged from Full mode. This switch does **not** reduce checks, captures, motion verification or exports.
  - **Lite mode (client demos only).** For a prospect demo derived from an existing template (T3). Never used for a new vault template. One reference site at most, short generated DESIGN.md, widths 390, 1440 and 1920 with normal and reduced motion, captures and AI pack only after owner approval.
- The edit to AGENTS.md is limited to: (1) naming the three modes, (2) stating that the competitor-research bullet may be skipped when the owner sets `research: none`, (3) pointing to `docs/PRODUCTION-MODES.md`. Show the exact diff in the PR description for the owner to approve before merge.
- Define the per-template convention that scripts rely on: `tokens.json` is the single source of truth for colours, fonts, radii and spacing; CSS reads them as variables; each homepage section is its own file in `sections/`; all copy lives in `data/`; `assets.json` lists every asset with size and alt text.
- Add a convention checker `npm run conform -- --id X` that reports which templates deviate and how. It never edits templates; migrating old templates is a separate, owner-approved task.
- Accept: docs reviewed against AGENTS.md for no contradictions; checker output tested on fixtures and on all existing templates (read-only).

### T1 — Extraction scripts

- `npm run tokens -- --id X`: reads CSS Modules, Tailwind config and theme variables; writes or updates `tokens.json`; reports contrast failures against WCAG AA.
- `npm run assets -- --id X`: scans images and video, records size, dimensions, format, missing alt text, unused files, oversized files.
- `npm run docs -- --id X`: generates a DESIGN.md and MOTION.md skeleton from routes, sections, tokens, assets and animation timeline files. Research, rationale and licensing sections stay as `TODO(owner/agent)`, never invented.
- Accept: golden-file tests with a fixture template; scripts are idempotent and never overwrite hand-written sections (use marked regions).

### T2 — Component splitter (safe mode)

- `npm run split -- --file path/to/Page.tsx --dry-run` uses the TypeScript compiler API to find top-level `<section>`, `<header>`, `<footer>` blocks and proposes `sections/*.tsx` files. It applies changes only with `--write` and only when it can prove the page still renders the same (props and imports preserved, type check passes). Otherwise it prints why and changes nothing.
- Accept: fixture tests; refuses on ambiguous structure; type check and a render snapshot pass after `--write`.

### T3 — Retheme and demo generator (shared with Studio P11)

- `client.json` schema: business name, tagline, logo, colour overrides, font choice from a vetted list, services, contact details, images, language. Validated with zod.
- `npm run demo -- --template X --client client.json --out DIR` copies the template, applies tokens and copy, rewrites asset references, checks for leftover fictional claims (fake reviews, awards, prices, addresses, template names) and fails if any remain, then builds a standalone export.
- The model is needed only for unusual layout changes, not for every demo.
- Accept: fixture client file produces a build that passes lint and type check; leftover-claim detector tested with positive and negative fixtures.

### T4 — Quality gate with short output

- `npm run gate -- --id X [--lite]` runs validate, lint, types, unit tests, overflow and contrast checks at the mode's widths, reduced-motion check and optional Lighthouse. It writes `gate-report.json` and prints at most 30 lines: pass or fail per check and the first failing items. Screenshots are saved to disk and referenced by path; they are not inlined unless asked.
- Accept: deliberately broken fixtures fail with readable messages; passing fixture prints under 15 lines.

### T5 — Handoff and session hygiene

- `npm run handoff -- --id X` appends the HANDOFF.md entry from the gate report (status, widths checked, test counts, unverified items) so the model does not write it.
- `docs/SESSION-PLAYBOOK.md`: one job per session; what files to read at the start (HANDOFF entry, template DESIGN.md, tokens.json, gate report) and what not to read; when to start a new session (after about 40 tool calls or when switching job); a one-paragraph "resume" note written to the template folder at the end of each session.
- Model guidance: bulk edits, test runs and exports on the smaller model; layout and motion design on the larger one. Document it as a recommendation, not an enforced setting.
- Accept: handoff generator tested on fixtures; playbook reviewed against AGENTS.md.

### T6 — Measure the saving

- `scripts/usage-report.ts` reads local Claude session logs (path passed as an argument, read-only) and prints tokens by category: output, cache reads, tool results by tool, images. Use it before and after Track T on one comparable demo and record the numbers in PROGRESS.md.
- Target: a lite-mode client demo uses less than a quarter of the tokens of a full-mode template. Report honestly if it does not.

### Order and dependencies

T0 → T1 → T4 → T5 → T3 (T3 also feeds Studio P11) → T2 → T6. T2 is last because it is the riskiest and least needed once new templates follow the T0 convention.
