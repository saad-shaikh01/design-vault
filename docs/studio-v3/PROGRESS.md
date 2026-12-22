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
| T2 Component splitter | done, pending owner review | tooling/t2-component-splitter | tests/split.test.ts (4 tests, 10 refusal/success cases): dry-run default writes nothing; `--write` on a temp copy splits header/sections/footer (incl. nested in `<main>`), moves and relativises imports, keeps page-used imports, copies "use client", type-check adds no diagnostics, static render identical; refuses local-variable dependence, props, unnamed/duplicate names, section-from-expression, single block, non-deterministic render; npm test (61), typecheck, eslint on new files pass; `npm run split` dry-run on one real template page (Configure.tsx) correctly refused (no blocks) | never run `--write` on a real template (by instruction); render proof stubs css/images/next/* and covers static SSR HTML only (no client interaction, no useId equality); only parameterless default-export pages with a single final return; type proof compares diagnostic counts per code, not messages; page formatted by prettier so diff may include whitespace |
| T3 Retheme and demo generator | done, pending owner review | tooling/t3-demo-generator | tests/demo.test.ts (5 tests): zod client.json schema, fixture client builds a standalone project that passes tsc and eslint, token/hex/font/copy/image swaps, source template unchanged, output into templates/ or public/ refused, claim detector positive and negative fixtures; npm test (57), typecheck, eslint on new files pass; `npm run demo` run on COF-001 with a minimal client file (read-only, output deleted): correctly failed on 2 leftover prices | `--build` (npm install + next build) not run; claim detector is regex based and misses numeric prices in data (`price: 22`) and unusual copy, so output still needs owner review; images only swap by asset name (svg to raster rewrites filename); no Studio P11 wiring; fonts limited to a vetted system-font list (no webfont loading); tsconfig.json now excludes tests/fixtures/demo |
| T4 Quality gate, short output | done, pending owner review | tooling/t4-quality-gate | tests/gate.test.ts (11 tests: pass fixture under 15 lines, broken fixtures fail readably, 30-line cap, real Chromium overflow/reduced-motion check on served fixture pages); npm test (44), lint (0 errors), typecheck pass; `gate --id COF-001 --lite` ran read-only on a real template | browser step not run against a real built template site (needs --url); Lighthouse path untested; reduced-motion check only detects infinite animations; vitest fails under the .claude worktree path unless run via a junction; open question: lint scope is the template folder only |
| T5 Handoff automation, session playbook | done, pending owner review | tooling/t5-handoff-playbook | tests/handoff.test.ts (8 tests: entry content, marked-region append/replace, idempotence, hand-written text preserved, dry-run, missing/invalid/mismatched report refused); npm test (52), eslint on new files and typecheck pass | not run against the real HANDOFF.md; docs/SESSION-PLAYBOOK.md self-reviewed against AGENTS.md only, no owner review; generator cannot know test counts (passed via --tests) or manual checks; the Resume note is a documented convention, not generated; open question: should resume notes live in DESIGN.md (chosen) or a separate RESUME.md |
| T6 Token usage report | done, pending owner review | tooling/t6-token-report | tests/usage-report.test.ts (3 tests, synthetic fixtures only): sums input/output/cache read/cache creation, dedupes streamed assistant messages by id, tool-result size by tool (chars/4 estimate) and image counts, skips bad JSON lines and non-.jsonl files, report contains no message text or emails, before/after comparison states honestly whether under a quarter; npm test (64), typecheck pass; reads only, no network, default output `.vault-reports/` (git-ignored) | not run on real logs; the before/after numbers for one comparable demo are NOT recorded (needs a full-mode and a lite-mode session, so the quarter target is unmeasured); tool results are a chars/4 estimate, not API-counted; images counted not sized; per-session attribution to a task is by path argument only; open question: which two sessions form the comparable baseline |

## Open questions

- T2: should the splitter also support pages that take props/params (needs a props-passing proof), and should it be allowed to run on a template without owner approval per template?
- T3: should the vetted font list include self-hosted web fonts (licence check per font)? Should the detector be extended to numeric price fields?

## Notes for the next session

None yet.
