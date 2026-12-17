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

## Client Studio · feature/client-studio

See docs/CLIENT-STUDIO.md for the eight phases, environment settings, single-owner operating model and launch boundaries. Set STUDIO_PASSWORD to enable the workspace. The reference catalog is read-only to Studio. Client data belongs in a private persistent directory. No existing template was changed.

Verified validation, build, TypeScript, lint, 12 unit tests and two production Studio flows including the MP4 path. The original browser suite passed 13 of 14 on its first full run. The Morrow touch test stopped at the second scene after mixing a swipe and wheel input. Kept the chapter and history assertions, used touch throughout and passed the isolated test. Provider credentials, production deployment, real billing and communications remain external. No live prospect data was used.

## Optional integrations · feature/client-studio

Local templates and CSV remain the defaults. Studio adds an Apify dataset reviewer and optional saved-task launcher, monthly usage accounting, local Lighthouse, Codex brief export and selectable AI providers for copy and outreach. Read docs/CLIENT-STUDIO.md for environment variables, cost controls and setup. Run npm ci to pick up the audit dependencies.

Production build, validation, types, unit tests and Studio flows passed. The Lighthouse smoke check measured a synthetic page at mobile and desktop sizes. Public website access, external account permissions, quotas, model availability and live Apify charges were not tested. The provider suite uses simulated responses. No cloud tasks were started.
