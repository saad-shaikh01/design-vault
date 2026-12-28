# Studio V3 progress

Update at the end of every session. Keep entries short.

| Phase | Status | Branch / PR | Verified | Not verified |
|---|---|---|---|---|
| P0 Foundations | done, PR pending owner review | studio-v3/p0-foundations | typecheck, lint, npm test (24), test:studio (8), next build, e2e:studio (3) pass; seed 5000 + index rebuild 0.5 s; old-db upgrade with backup tested | Not verified on a real production database copy |
| P1 Leads list API and UI | done, PR pending owner review (based on P0 branch) | studio-v3/p1-leads-list | typecheck, lint (0 errors), npm test (38 incl. 13 filter/sort unit tests and 10k perf), test:studio (8), next build, e2e:studio (7: filter, dropdown keyboard/Escape/outside click, URL restore, back/forward pagination, sort, search, bulk select incl. select-all-matching, saved view, CSV, reduced motion, 401). 10,000 leads: list+facets 8–60 ms alone; search+filters ~45–57 ms | Board view, column picker, drag between stages and bulk actions other than CSV export (set stage, tag, sequence, drafts, schedule, suppress) are not built: they need P2/P3/P6 data. Tag filter works on `leads_index.tags` but nothing writes tags yet. Channel filter reads `messages` (empty until P3). Not checked at 1920/2560 or touch devices. Under heavy CPU contention (parallel test files) perf is 2-3x slower; the all-rows-match search case was ~80-110 ms before the contact-column LIKE was limited to digit/@ tokens |
| P2 Shell, dashboard, lead workspace | done, pending owner review (based on P1 branch) | studio-v3/p2-shell-workspace | typecheck, lint (0 errors), npm test (52, incl. 14 new unit tests for bulk, board, tasks, tags, timeline, dashboard, v2→v3 migration, board/column logic), test:studio, next build, e2e:studio (17: old import→pitch→approval→revoke flow retargeted to the new routes, all P1 list tests, new dashboard, workspace, board drag/undo/keyboard/touch, bulk, dialogs, reduced motion, 401). Overflow check on 9 routes at 320/768/1440/1920/2560; screenshots inspected at 320, 1440, 1920, 2560 (dashboard, workspace, board incl. mid-drag) | Not run with a real touch device (Playwright touch emulation only). Dashboard cards for sends, caps and reply rate show 0/— until P3-P7 data exists (queries are tested against inserted `messages` rows). Settings page only shows provider/usage; sender, caps, suppression list and backup arrive later. Analytics still loads all leads (`/api/studio`), P8 replaces it. Board loads 20 cards per column (up to 100), not virtualised |
| P3 Messaging core (mock) | done, pending owner review (based on P2 branch) | studio-v3/p3-messaging-core | typecheck, lint (0 errors), npm test (71, incl. 19 new P3 unit tests: variable engine, template validation, status flow, every dispatch guard and their order, opt-out cancellation, unsubscribe token, append-only send_log, bulk drafts, dashboard data), test:studio (8), next build, e2e:studio (all flows incl. 9 new: settings gate, draft → edit → approve → mock send, dashboard approve/send, batch approval dialog with recipients and caps, templates validation, public unsubscribe, generate drafts from the list, reduced motion, overflow at 320/768/1440/1920/2560 on outbox, templates, settings and the lead outreach tab). Screenshots inspected at 1440 and 320 | No real provider exists: nothing was sent anywhere, only the Mock adapter (in-memory plus `<STUDIO_DIR>/mock-outbox.jsonl`). Scheduled/approved messages are only sent when the owner presses Send; automatic sending of due scheduled messages arrives with the P6 worker. Send window and caps use one settings time zone, not each lead's time zone. Per-domain cap, warm-up ramp and 45–150 s spacing are P4. Not checked on a real touch device. Opt-out phrase detection on logged replies is P7 (the `/u/[token]` link, Do not contact, bulk suppress and the client "stop" button all suppress and cancel queued messages) |
| P4 Email sending | done, pending owner review (based on P3 branch) | studio-v3/p4-email-sending | typecheck, lint (0 errors), npm test (101, incl. 30 new P4 tests), test:studio (8), next build, e2e:studio (28, incl. 2 new P4 flows). Tests use an in-process loopback SMTP sink (smtp-server) and a fake fetch for Resend: headers (From, Reply-To, List-Unsubscribe incl. mailto, One-Click Post, Message-ID), text+HTML, postal-address footer, unsubscribe link, per-domain cap, warm-up ramp (5,8,12,18,25,35,50,70,100), 45-150 s spacing with injected clock, send window by time zone, MX/address hygiene with injectable resolver, hard (550) and soft bounce handling, bounce spike, test-email-to-self, secrets absent from logs/settings/API payloads. UI: provider dropdown, live/mock banner, confirm dialog (Escape, keyboard), reduced motion, no overflow at 320-2560 | **No real provider was exercised**: no real SMTP server, Resend API or email address was contacted. Nodemailer was only run against the loopback sink; the Resend request shape is checked against a fake fetch, not against Resend. Real MX lookups (default node:dns resolver) were never run. Bounce intake is manual (API op `bounce`) or from SMTP 550-554 at send time; provider webhooks and IMAP bounce reading are P7. Spacing, per-domain cap and warm-up apply only to real adapters (mock sends are unthrottled). Not checked on a real touch device |
| P5 WhatsApp | done, pending owner review (based on P4 branch) | studio-v3/p5-whatsapp | typecheck, lint (0 errors), npm test (138, incl. 37 new P5 tests), test:studio (8), next build, e2e:studio (32, incl. 4 new P5 flows). Tests: E.164 normalisation (national, 00, (0), default country, rejects), wa.me link builder (UTF-8 encoding, line breaks, long text shortened at a word boundary and flagged, control chars, invalid numbers), assisted flow (link only, nothing recorded until Mark as sent, all dispatch guards still apply), Cloud adapter against a fake fetch (template payload, parameter mapping, opt-in gating, 24 h free-text window, permanent vs retryable errors, token never in logs/settings/API payloads), live switch needs cloud mode, a template and explicit confirmation. UI: mode banner and chip, styled mode/country dropdowns (keyboard, Escape, outside click), confirm dialogs, Mark-as-sent prompt (focus, Escape), consent control, reduced motion, no overflow 320-2560 | **No real WhatsApp, Meta or wa.me service was contacted.** The Cloud API request shape is checked against a fake fetch, not against Meta; e2e stubs wa.me in the browser. Delivery status webhooks and inbound replies (opt-out detection) are not built (P7). Opt-in is a per-lead record only (no import). Not checked on a real phone or touch device. Default mode is Mock (see open questions) |
| P6 Sequences and follow-ups | not started | | | |
| P7 Replies and inbox | not started | | | |
| P8 Analytics and data safety | not started | | | |
| P9 Deployment and hardening | not started | | | |
| P10 Lead sourcing and enrichment | not started | | | |
| P11 Pitch page and demo hosting | not started | | | |
| P12 Notifications and daily digest | not started | | | |
| P13 AI assistance | not started | | | |
| P14 Proposals, packages, invoices | not started | | | |
| P15 Delivery and client portal | not started | | | |
| P16 CRM depth | not started | | | |
| P17 Compliance and data rights | not started | | | |
| P18 Platform, integrations, team | not started | | | |
| T0 Conventions and production modes | not started | | | |
| T1 Extraction scripts | not started | | | |
| T2 Component splitter | not started | | | |
| T3 Retheme and demo generator | not started | | | |
| T4 Quality gate, short output | not started | | | |
| T5 Handoff automation, session playbook | not started | | | |
| T6 Token usage report | not started | | | |

## Open questions

- P1 (closed in P2): list rows now link to `/studio/leads/[id]`; board, column picker and the bulk actions that do not need P3/P6 (set stage, tag, suppress, CSV) are built. Bulk add-to-sequence, generate drafts and approve/schedule remain for P3/P6.
- P1: migration 2 adds sort/facet indexes to `leads_index`; confirm acceptable for existing production databases (idempotent, indexes only).

## P3 notes

- Migration 4: `unsubscribe_tokens` table, `messages(lead_id,status)` index, four default templates seeded from the old `outreach.ts` drafts (`default-{email,whatsapp}-{first,followup}`). `outreach.ts` still drives the legacy "Prepare a message" form for Instagram, LinkedIn, Call and Video.
- Messaging code is in `lib/studio/messaging/` (vars, templates, messages, dispatch, optout, suppression, settings, adapter, log). Endpoints: `/api/studio/messages`, `/api/studio/templates`, `/api/studio/messaging` (settings, suppression, mock outbox, send log), public `/u/[token]` (GET confirms, POST unsubscribes, also accepts RFC 8058 one-click). `proxy.ts` lets `/u/<48 hex>` through without the owner login.
- Dispatch guard order: suppressed, blocked, link expired, caps, send window, settings complete, then recipient validity and due time. Suppressed/blocked cancel the message, an expired link fails it, caps/window/settings leave it queued.
- Stage `Demo ready` (and New/Qualified) moves to `Contacted` and `lead.sent` increments after a successful send; follow-up defaults to +3 days when empty.
- Settings (sender, postal address, caps up to 100, send window, time zone) are stored as JSON in `studio_settings` under `messaging`; `STUDIO_SENDER` is still honoured as the sender fallback. `STUDIO_ORIGIN` overrides the origin used for pitch and unsubscribe links (defaults to the request origin).
- Open questions: confirm that queued messages should wait for the P6 worker rather than send on a timer in this phase; confirm the default window 09:00–18:00 and caps of 10; decide whether the legacy "Record as sent" form should keep working next to the outbox once real providers exist.

## P4 notes

- Migration 5: `messages.recipient`, `bounces` table. Settings gained emailProvider (mock/smtp/resend), realSending, fromEmail, replyTo, domainCap, spacing, warm-up. Secrets come only from env: `STUDIO_SMTP_HOST/PORT/USER/PASS/SECURE`, `RESEND_API_KEY`. Default stays mock; real needs provider + from address + confirmation (`confirmRealSending`), and live mode without credentials blocks as settings_incomplete (never falls back silently).
- New guards after the P3 ones: `domain_capped`, `too_soon` (spacing), address/MX check (`invalid_recipient`). Warm-up lowers the email cap. New deps: nodemailer, smtp-server (dev). e2e config sets loopback SMTP env for the sink on port 2599.
- Open questions: confirm warm-up ramp table and default per-domain cap 3; should manual Send bypass spacing; DNS timeouts currently do not block a send; whether to treat Resend 4xx validation errors as permanent.

## P5 notes

- Migration 6: index on messages for reply lookups. Settings: whatsappMode (mock/assisted/cloud), whatsappLive, defaultCountry, whatsappTemplates (first/followup: name, language, params). Credentials only from env: WHATSAPP_MODE=cloud, WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, optional WHATSAPP_API_VERSION. Cloud is active only when mode=cloud AND live switched on with confirmation; selected-but-off behaves as mock; live without credentials blocks (settings_incomplete).
- New guards: opt_in_required, template_missing (cloud only). Assisted: dispatch returns status awaiting_confirmation with a wa.me url; op mark-sent records the send. New ops: messages send/mark-sent, messaging opt-in. Lead.optIn is stored in the lead body.
- Open questions: the plan says assisted is "ready by default"; the default setting is Mock so existing behaviour and tests are unchanged (switch in Settings). Confirm that a reply on WhatsApp counts as opt-in. Opt-in is not auto-withdrawn on an opt-out phrase until P7.

## Notes for the next session

- P2 added migration 3 (`leads_index.has_demo/share_expires/sent`, tasks index) and `Lead.tags` (stored in the lead body, mirrored to `leads_index.tags`). Run the app once on a copy of the production DB to take the automatic `.bak-2` backup.
- `/api/studio` accepts `lean: true` (POST) or `?lean=1` (GET) to skip the full lead list; the old shape is unchanged without it.
- New endpoints: `GET /api/studio/dashboard`, `GET|POST /api/studio/leads/[id]` (tasks, tags), `POST /api/studio/leads` ops `bulk` and `move`, `GET /api/studio/leads?board=1`.
- Open questions: "Replies to answer" treats `messages` rows with kind `reply` and status `replied` as unanswered inbound replies; P7 should confirm that status model. Suppress cannot be undone from the list because the existing model has no un-block.
