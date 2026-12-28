# DesignVault handoff

Phase 3, agency batch. Keep all three references in draft pending Saad’s review.

- AGE-001 Offset Press is the architecture pilot.
- DMA-001 Folio is the seven-page editorial benchmark.
- DMA-002 Ruckus is the eight-page motion and typography reference. Start at /preview/DMA-002. Three fictional campaign stories, local brief download, eight homepage sections. Research, rights and adaptation notes live in templates/agency/ruckus/DESIGN.md.

Keep one Next.js app, file discovery, Tailwind v4 for new templates plus isolated CSS Modules, local token and asset manifests, and shared URL helpers. Existing CSS-only designs remain unchanged. Use Node 24 and npm ci. On a fresh checkout generate Next declarations with the build before standalone type checking. Use CHROMIUM_PATH for system Chromium. Run capture against the production server, then export and pack:ai with --id DMA-002 into fresh destinations.

Template production is paused. Ruckus needs structural and motion review before any redesign. When production resumes, research DMA-003 (dark cinematic), then DMA-004 (Swiss corporate) and DMA-005 (performance). Start each with fresh reference research focused on direct competitors (Pinterest optional). Keep unrelated templates and captures untouched.

Verified DMA-002 with both production builds, validation, lint, types, 8 unit and 7 browser tests, 48 audited captures and AI ZIP integrity. Standalone routes also checked at 320px.

## Electronics · ELE-001 Voltfern

Draft pending Saad’s review at /preview/ELE-001. First electronics entry, independent of the agency batch. Seven home sections, catalog, comparison, kits, care, bag and nine model pages. Browser storage and downloadable shopping list only. Product specs and policies are fictional. Research, asset terms and adaptation notes are in templates/electronics/voltfern/DESIGN.md.

Checked metadata and discovery, lint, TypeScript, nine unit tests, production build, nine Playwright tests, image decoding and all routes at 320, 390, 768, 1024, 1440 and 1920px. No captures, standalone export or AI archive commissioned. Keep draft and wait for review.

Voltfern review pass added custom keyboard sorting, animated result changes, scroll and control feedback, and a full-width desktop stage. See AGENTS.md for the ongoing interaction and wide-screen review requirements. ELE-001 remains draft.

## Coffee · COF-001 Morrow

Draft 0.1.0 pending Saad’s review at /preview/COF-001. Eight routes including a scroll-controlled Blender and Canvas coffee ritual, roast filter, finder, three coffees, brew calculator and local bag. Fictional US store. Saving the list does not place an order. Read templates/coffee/morrow/DESIGN.md and MOTION.md. Editable Blender source lives in animations/studio.py in the repository.

Verified discovery, validation, lint, TypeScript, nine unit tests, fourteen Playwright tests, vault and standalone production builds, and responsive Chromium checks from 320 to 2560 px. Desktop frame pacing varied. See MOTION.md for measurements. No capture archive committed.

Homepage revision for COF-001 (draft) adds a tapered pour, impact ripples, portrait-specific timing and a three-roast finale. Retains the Blender plates and procedural Canvas rendering.

## DesignVault library UI

The gallery, Explorer and inspector now use local JavaScript shadcn/ui components in `app/components/ui`. The library uses Geist and Tailwind utilities without a global reset. Keep library styles out of template layouts and preserve the `vault-popover` class on portaled controls when updating shadcn.

The unfiltered library opens on Drafts when Published is empty. Unscoped search URLs still search published entries. Bookmarks, view layout and light or dark mode are local to the browser. New draft prepares the existing CLI command. It requires running that command in the project folder. Morrow and Voltfern have new gallery thumbnails only. No templates or statuses changed.

Verified on Node 24 with validation, lint, type checking, a production build, 9 unit tests and 17 Playwright tests. Chromium checks included widths from 320 to 2560 px, simulated touch, keyboard navigation, both color schemes and reduced motion. Morrow's touch test waits for the swipe to finish before switching to wheel input.

## Scroll reference tooling

The project skill at .agents/skills/design-vault/SKILL.md uses scripts/motion.ts to retrieve compact notes from research/motion. Five sampled Pinterest studies are separate from the niche catalog and from Morrow’s source. No template, status or gallery changes. Use Node 24 with dependencies installed. Run node --test scripts/motion.test.mjs after edits. The skill guides an agent through draft creation and review. The CLI alone performs local research lookup and ingestion only.

## Studio V2 and COO-001 Dunk Club

Use docs/STUDIO.md and the project skill for new briefs. The drawer of Codrops links is an HTML-checked technique index. The five visual studies remain in the independent offline motion catalog. Keep original media and API credentials outside version control. Paid generation is opt-in and was tested with a mock. Main authoring, art inspection and repairs run through Codex. The CLI does not train models or independently design websites.

COO-001 is a fictional draft at /preview/COO-001. Its eight homepage sections lead to three product pages, a six-cookie local box and a guide. The campaign uses generated food cutouts and photography, scroll-scrubbed assembly and a CSS 3D carton. No checkout or real inventory. See templates/cookies/dunk-club/DESIGN.md and MOTION.md. Keep all other drafts untouched.

Validated on Node 24 with lint, strict types, 9 existing unit tests, 12 Studio and motion tests, 20 Playwright tests, 57 audited captures, AI archive integrity, production builds and a 320px standalone check of all six routes. The portable render helpers were exercised separately with Blender 4.3, FFmpeg and a Three.js WebGL shader smoke test. Two unrecorded 160-interval forward and reverse sweeps on headless Chromium at 390 and 1440 measured 16.8 ms p95. Desktop capture overhead and machine load increased recorded intervals to 50–83.3 ms. Verify on target hardware before deployment. Review notes are an agent judgment. The draft awaits owner review.

## Client Studio · feature/client-studio

See docs/CLIENT-STUDIO.md for the eight phases, environment settings, single-owner operating model and launch boundaries. Set STUDIO_PASSWORD to enable the workspace. The reference catalog is read-only to Studio. Client data belongs in a private persistent directory. No existing template was changed.

Verified validation, build, TypeScript, lint, 12 unit tests and two production Studio flows including the MP4 path. The original browser suite passed 13 of 14 on its first full run. The Morrow touch test stopped at the second scene after mixing a swipe and wheel input. Kept the chapter and history assertions, used touch throughout and passed the isolated test. Provider credentials, production deployment, real billing and communications remain external. No live prospect data was used.

## Optional integrations · feature/client-studio

Local templates and CSV remain the defaults. Studio adds an Apify dataset reviewer and optional saved-task launcher, monthly usage accounting, local Lighthouse, Codex brief export and selectable AI providers for copy and outreach. Read docs/CLIENT-STUDIO.md for environment variables, cost controls and setup. Run npm ci to pick up the audit dependencies.

Production build, validation, types, unit tests and Studio flows passed. The Lighthouse smoke check measured a synthetic page at mobile and desktop sizes. Public website access, external account permissions, quotas, model availability and live Apify charges were not tested. The provider suite uses simulated responses. No cloud tasks were started.

## Combined vault, authoring skill and Client Studio

The current library header links to Client Studio. The authoring skill remains at `.agents/skills/design-vault/SKILL.md`. See docs/CLIENT-STUDIO.md for owner authentication, standalone capture credentials and database storage. Preserve the private .studio directory. The two Studio test suites are distinct. Run both npm test and npm run test:studio.

Verified on Node 24 with a clean install, validation of six templates, production build, lint, types, 31 unit and script tests, 21 library browser tests and three Client Studio flows including local MP4 generation. Both Morrow mobile input combinations passed. Checked header fit at 14 widths from 320 to 2560px, unconfigured Studio access, local Lighthouse against a fixture, COO-001 export and AI archive integrity. In an isolated checkout, protected Studio V2 verification regenerated 57 captures and passed the six-width audit and existing review gate. No existing template or capture was replaced in the merge. Live third-party accounts and deployment were outside this check.

## Architecture · ARC-001 Terraform

Draft at /preview/ARC-001, not approved. Seven routes: home (nine sections with a scroll walkthrough and plan), work index, three concept projects, materials and a local site brief. Fictional studio, nothing is sent. Read templates/architecture/terraform/DESIGN.md and MOTION.md. Imagery is original Blender 4.5 Cycles output from animations/studio.py (pass an absolute --out path).

Verified on Node 24: validation, lint (no errors, 14 warnings), types, 9 unit tests, 12 Studio and motion tests, 24 Playwright tests, 66 captures, AI pack, and a standalone export install, build and route check. Audit widths 320 to 2560px had no issues. Unrecorded scroll sweeps measured 17 ms p95 at 390 and 1440px. The recorded audit measured 33 and 50 ms. Touch was emulated only.

The quality gate fails at 83.65. Blockers: the renders are stylised, not photorealistic, and the three projects share one massing generator. Next pass needs better assets (for example CC0 PBR textures, an HDRI and modelled furniture) and a distinct plan per project, then new renders, audit and review.

## Studio V3 P2 · studio-v3/p2-shell-workspace

Studio now runs as routes under /studio (dashboard, leads table and board, lead workspace, discover, add, analytics, settings, placeholders for outbox, sequences, templates and inbox). The old single-page UI is split into route components. See docs/studio-v3/PROGRESS.md for what was verified and what was not. No template was changed.

## Studio V3 P6 · studio-v3/p6-sequences

Sequences and follow-ups: builder at /studio/sequences, a sequence worker (`npm run studio:worker`, mock email unless real sending is switched on in Settings), bulk add-to-sequence and approve-and-schedule in the lead list. The owner approves a batch once; the worker schedules due emails, turns WhatsApp steps into tasks, and stops on reply, opt-out, suppression or a later stage. A visible pause switch stops all automatic sending. Nothing real was sent in any test. See docs/studio-v3/PROGRESS.md.

## Studio V3 P8 · studio-v3/p8-analytics-safety

Analytics at /studio/analytics (funnel, send/reply/meeting rates by sequence, template, industry, channel, CSV export, send-log reconciliation) and data safety in Settings (backup now via VACUUM INTO into STUDIO_DIR/backups, verify, download, suppression CSV import with preview and export). Restore is deliberately a command: `npm run studio:restore -- <file> [--confirm]`. See docs/studio-v3/PROGRESS.md for definitions and open questions.

## Studio V3 integration · integration/studio-v3-and-tooling

All Studio V3 phases (P0 to P18) and Track T tooling (T0 to T6) are merged on this branch; `main` is untouched. Details, conflicts and open decisions: docs/studio-v3/PROGRESS.md (section "Integration").

- Run: `npm ci`, `npm run index`, `npm run build`, set `STUDIO_PASSWORD` (16+ characters), `npm start`; second process `npm run studio:worker`. Deploy steps: docs/studio-v3/DEPLOY.md (Docker image not built or run here).
- Migrations now use a `schema_migrations` ledger (versions 1 to 100); a backup is taken before any upgrade.
- Tests: `npm test` (then serial `test:perf`), `npm run test:studio`, `STUDIO_E2E_PORT=<free port> npm run e2e:studio` (flows run in phase order). Vitest does not start under a `.claude` path: run from a junction outside it.
- Every default adapter is Mock; nothing real is sent until the owner configures a provider.
