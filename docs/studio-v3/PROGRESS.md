# Studio V3 progress

Update at the end of every session. Keep entries short.

| Phase | Status | Branch / PR | Verified | Not verified |
|---|---|---|---|---|
| P0 Foundations | done, PR pending owner review | studio-v3/p0-foundations | typecheck, lint, npm test (24), test:studio (8), next build, e2e:studio (3) pass; seed 5000 + index rebuild 0.5 s; old-db upgrade with backup tested | Not verified on a real production database copy |
| P1 Leads list API and UI | done, PR pending owner review (based on P0 branch) | studio-v3/p1-leads-list | typecheck, lint (0 errors), npm test (38 incl. 13 filter/sort unit tests and 10k perf), test:studio (8), next build, e2e:studio (7: filter, dropdown keyboard/Escape/outside click, URL restore, back/forward pagination, sort, search, bulk select incl. select-all-matching, saved view, CSV, reduced motion, 401). 10,000 leads: list+facets 8–60 ms alone; search+filters ~45–57 ms | Board view, column picker, drag between stages and bulk actions other than CSV export (set stage, tag, sequence, drafts, schedule, suppress) are not built: they need P2/P3/P6 data. Tag filter works on `leads_index.tags` but nothing writes tags yet. Channel filter reads `messages` (empty until P3). Not checked at 1920/2560 or touch devices. Under heavy CPU contention (parallel test files) perf is 2-3x slower; the all-rows-match search case was ~80-110 ms before the contact-column LIKE was limited to digit/@ tokens |
| P2 Shell, dashboard, lead workspace | done, pending owner review (based on P1 branch) | studio-v3/p2-shell-workspace | typecheck, lint (0 errors), npm test (52, incl. 14 new unit tests for bulk, board, tasks, tags, timeline, dashboard, v2→v3 migration, board/column logic), test:studio, next build, e2e:studio (17: old import→pitch→approval→revoke flow retargeted to the new routes, all P1 list tests, new dashboard, workspace, board drag/undo/keyboard/touch, bulk, dialogs, reduced motion, 401). Overflow check on 9 routes at 320/768/1440/1920/2560; screenshots inspected at 320, 1440, 1920, 2560 (dashboard, workspace, board incl. mid-drag) | Not run with a real touch device (Playwright touch emulation only). Dashboard cards for sends, caps and reply rate show 0/— until P3-P7 data exists (queries are tested against inserted `messages` rows). Settings page only shows provider/usage; sender, caps, suppression list and backup arrive later. Analytics still loads all leads (`/api/studio`), P8 replaces it. Board loads 20 cards per column (up to 100), not virtualised |
| P3 Messaging core (mock) | not started | | | |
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

## Notes for the next session

- P2 added migration 3 (`leads_index.has_demo/share_expires/sent`, tasks index) and `Lead.tags` (stored in the lead body, mirrored to `leads_index.tags`). Run the app once on a copy of the production DB to take the automatic `.bak-2` backup.
- `/api/studio` accepts `lean: true` (POST) or `?lean=1` (GET) to skip the full lead list; the old shape is unchanged without it.
- New endpoints: `GET /api/studio/dashboard`, `GET|POST /api/studio/leads/[id]` (tasks, tags), `POST /api/studio/leads` ops `bulk` and `move`, `GET /api/studio/leads?board=1`.
- Open questions: "Replies to answer" treats `messages` rows with kind `reply` and status `replied` as unanswered inbound replies; P7 should confirm that status model. Suppress cannot be undone from the list because the existing model has no un-block.
