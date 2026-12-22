# Studio V3 progress

Update at the end of every session. Keep entries short.

| Phase | Status | Branch / PR | Verified | Not verified |
|---|---|---|---|---|
| P0 Foundations | done, PR pending owner review | studio-v3/p0-foundations | typecheck, lint, npm test (24), test:studio (8), next build, e2e:studio (3) pass; seed 5000 + index rebuild 0.5 s; old-db upgrade with backup tested | Not verified on a real production database copy |
| P1 Leads list API and UI | done, PR pending owner review (based on P0 branch) | studio-v3/p1-leads-list | typecheck, lint (0 errors), npm test (38 incl. 13 filter/sort unit tests and 10k perf), test:studio (8), next build, e2e:studio (7: filter, dropdown keyboard/Escape/outside click, URL restore, back/forward pagination, sort, search, bulk select incl. select-all-matching, saved view, CSV, reduced motion, 401). 10,000 leads: list+facets 8–60 ms alone; search+filters ~45–57 ms | Board view, column picker, drag between stages and bulk actions other than CSV export (set stage, tag, sequence, drafts, schedule, suppress) are not built: they need P2/P3/P6 data. Tag filter works on `leads_index.tags` but nothing writes tags yet. Channel filter reads `messages` (empty until P3). Not checked at 1920/2560 or touch devices. Under heavy CPU contention (parallel test files) perf is 2-3x slower; the all-rows-match search case was ~80-110 ms before the contact-column LIKE was limited to digit/@ tokens |
| P2 Shell, dashboard, lead workspace | done, pending owner review (based on P1 branch) | studio-v3/p2-shell-workspace | typecheck, lint (0 errors), npm test (52, incl. 14 new unit tests for bulk, board, tasks, tags, timeline, dashboard, v2→v3 migration, board/column logic), test:studio, next build, e2e:studio (17: old import→pitch→approval→revoke flow retargeted to the new routes, all P1 list tests, new dashboard, workspace, board drag/undo/keyboard/touch, bulk, dialogs, reduced motion, 401). Overflow check on 9 routes at 320/768/1440/1920/2560; screenshots inspected at 320, 1440, 1920, 2560 (dashboard, workspace, board incl. mid-drag) | Not run with a real touch device (Playwright touch emulation only). Dashboard cards for sends, caps and reply rate show 0/— until P3-P7 data exists (queries are tested against inserted `messages` rows). Settings page only shows provider/usage; sender, caps, suppression list and backup arrive later. Analytics still loads all leads (`/api/studio`), P8 replaces it. Board loads 20 cards per column (up to 100), not virtualised |
| P3 Messaging core (mock) | done, pending owner review (based on P2 branch) | studio-v3/p3-messaging-core | typecheck, lint (0 errors), npm test (71, incl. 19 new P3 unit tests: variable engine, template validation, status flow, every dispatch guard and their order, opt-out cancellation, unsubscribe token, append-only send_log, bulk drafts, dashboard data), test:studio (8), next build, e2e:studio (all flows incl. 9 new: settings gate, draft → edit → approve → mock send, dashboard approve/send, batch approval dialog with recipients and caps, templates validation, public unsubscribe, generate drafts from the list, reduced motion, overflow at 320/768/1440/1920/2560 on outbox, templates, settings and the lead outreach tab). Screenshots inspected at 1440 and 320 | No real provider exists: nothing was sent anywhere, only the Mock adapter (in-memory plus `<STUDIO_DIR>/mock-outbox.jsonl`). Scheduled/approved messages are only sent when the owner presses Send; automatic sending of due scheduled messages arrives with the P6 worker. Send window and caps use one settings time zone, not each lead's time zone. Per-domain cap, warm-up ramp and 45–150 s spacing are P4. Not checked on a real touch device. Opt-out phrase detection on logged replies is P7 (the `/u/[token]` link, Do not contact, bulk suppress and the client "stop" button all suppress and cancel queued messages) |
| P4 Email sending | not started | | | |
| P5 WhatsApp | not started | | | |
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

## Notes for the next session

- P2 added migration 3 (`leads_index.has_demo/share_expires/sent`, tasks index) and `Lead.tags` (stored in the lead body, mirrored to `leads_index.tags`). Run the app once on a copy of the production DB to take the automatic `.bak-2` backup.
- `/api/studio` accepts `lean: true` (POST) or `?lean=1` (GET) to skip the full lead list; the old shape is unchanged without it.
- New endpoints: `GET /api/studio/dashboard`, `GET|POST /api/studio/leads/[id]` (tasks, tags), `POST /api/studio/leads` ops `bulk` and `move`, `GET /api/studio/leads?board=1`.
- Open questions: "Replies to answer" treats `messages` rows with kind `reply` and status `replied` as unanswered inbound replies; P7 should confirm that status model. Suppress cannot be undone from the list because the existing model has no un-block.
