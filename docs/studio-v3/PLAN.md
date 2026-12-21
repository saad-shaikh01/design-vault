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
