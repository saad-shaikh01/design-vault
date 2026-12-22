# Studio V3 progress

Update at the end of every session. Keep entries short.

| Phase | Status | Branch / PR | Verified | Not verified |
|---|---|---|---|---|
| P0 Foundations | not started | | | |
| P1 Leads list API and UI | not started | | | |
| P2 Shell, dashboard, lead workspace | not started | | | |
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
| T0 Conventions and production modes | done, PR pending owner review | tooling/t0-production-modes | conform tests pass; conform --all run read-only on 9 templates (88 deviations reported, none edited) | AGENTS.md diff needs owner approval |
| T1 Extraction scripts | done, pending owner review | tooling/t1-extraction-scripts | tests/extract.test.ts golden-file, idempotence, marker-preservation and dry-run tests pass; npm test, lint (0 errors), typecheck pass; scripts run with --dry-run on COF-001 (read-only, nothing written) | not run against every real template; assets "unused" is a heuristic; contrast covers flat rules only |
| T2 Component splitter | not started | | | |
| T3 Retheme and demo generator | not started | | | |
| T4 Quality gate, short output | done, pending owner review | tooling/t4-quality-gate | tests/gate.test.ts (11 tests: pass fixture under 15 lines, broken fixtures fail readably, 30-line cap, real Chromium overflow/reduced-motion check on served fixture pages); npm test (44), lint (0 errors), typecheck pass; `gate --id COF-001 --lite` ran read-only on a real template | browser step not run against a real built template site (needs --url); Lighthouse path untested; reduced-motion check only detects infinite animations; vitest fails under the .claude worktree path unless run via a junction; open question: lint scope is the template folder only |
| T5 Handoff automation, session playbook | done, pending owner review | tooling/t5-handoff-playbook | tests/handoff.test.ts (8 tests: entry content, marked-region append/replace, idempotence, hand-written text preserved, dry-run, missing/invalid/mismatched report refused); npm test (52), eslint on new files and typecheck pass | not run against the real HANDOFF.md; docs/SESSION-PLAYBOOK.md self-reviewed against AGENTS.md only, no owner review; generator cannot know test counts (passed via --tests) or manual checks; the Resume note is a documented convention, not generated; open question: should resume notes live in DESIGN.md (chosen) or a separate RESUME.md |
| T6 Token usage report | not started | | | |

## Open questions

None yet.

## Notes for the next session

None yet.
