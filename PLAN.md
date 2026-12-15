# Implementation backlog

Work in sequence. Each milestone should land as a reviewable commit with its tests. Commands below are planned interfaces. The first real template is a separate creative task after milestone 4.

## 1. Foundation and contracts

- [ ] Pin a supported Node LTS and compatible Next.js, React and npm versions. Commit package-lock.json. Enable strict TypeScript, ESLint, Zod, Vitest and Playwright. Use cross-platform Node scripts and normalized POSIX manifest paths.
- [ ] Implement CONTRACT.md schemas, industry prefix map, style vocabulary and shared route and asset helpers. Document setup for Windows and Linux.
- [ ] Add fixture-only tests for empty library, duplicate IDs, malformed metadata, missing pages and asset traversal. Keep fixtures outside template discovery.

**Exit** — Clean npm ci, lint, typecheck, unit tests and production build succeed with zero templates. No credentials or external services required.

## 2. File discovery and authoring CLI

- [ ] Implement npm run create -- --industry real-estate --slug example. Allocate ID, create draft directories and metadata, and refuse overwrites. Keep incomplete drafts out of the import map with actionable diagnostics.
- [ ] Implement npm run validate and npm run index. Scan manifests in stable order. Emit catalog summaries, section references and an explicit lazy import map for pages and layouts. Avoid importing source into gallery bundles.
- [ ] Run indexing before dev and build. Document rerunning index after adding routes. Skip unchanged writes, stage validated output before replacement and preserve the previous good registry on failure.
- [ ] Log JSON records with command, ID, input hash, elapsed time and error path. Return nonzero on invalid published entries. Retry only transient I/O with bounded exponential backoff.

**Exit** — Reindexing twice produces byte-identical output. Renaming or removing a page updates the map. A bad manifest identifies the exact field and leaves the last valid catalog usable.

## 3. Routing and isolation

- [ ] Resolve /preview/<ID>/<path> using the generated map. Unknown IDs and routes return 404. Keep the template layout and navigation consistent across pages. Support refresh, history and direct nested links.
- [ ] Render in an iframe keyed by template ID. Use full document navigation across templates. Keep global resets local to the preview, scope tokens and clean up timers, listeners and animation contexts.
- [ ] Test using two tiny synthetic fixtures with conflicting fonts, colors and button rules. These are test inputs only. Same-origin iframes isolate styles but do not sandbox arbitrary scripts.

**Exit** — Playwright switches A → B → A and checks computed styles inside and outside the frame. Nested routes, keyboard navigation and browser back work without console errors.

## 4. Discovery and reference selection

- [ ] Implement / gallery with empty state, thumbnail cards, search by ID/name, niche, style, theme and section filters. Store filters in URL parameters. Lazy-load images and paginate results.
- [ ] Implement /template/<ID> with page selector, section list, palette, font samples, copy ID, open preview and viewport widths 390, 768 and 1440. Use a scaled iframe for narrow screens.
- [ ] Add Copy for AI with primary ID, selected page, optional secondary section IDs, design file paths and destination instructions. Warn when references require separate file access.

**Exit** — Find a fixture by niche and style, open its second page, switch viewports, copy the reference and restore search via browser history. Confirm gallery requests no unrelated template scripts.

## 5. First creative pilot and capture

- [ ] Agree on one niche, audience, business goal, page map, visual direction and asset rights. Produce one complete multi-page template. Review desktop and mobile before expanding the collection.
- [ ] Implement npm run capture -- --id <ID>. Wait for local fonts, decoded images and a deterministic ready state. Scroll lazy content, freeze transient effects and capture page and section WebPs at 390×844, 768×1024 and 1440×900.
- [ ] Key captures by source, assets, viewport and browser version. Resume missing or failed captures. Keep approved baselines separate from candidate screenshots.
- [ ] Test internal links, overflow, focus order, menu states, reduced motion, missing assets and accessibility using Playwright and axe. Review typography, hierarchy and crops manually.

**Exit** — Every route has three reviewed captures, working navigation and no unresolved critical accessibility issues. The owner approves the design before publication.

## 6. AI handoff and standalone export

- [ ] Implement npm run pack:ai -- --id <ID> with a concise Markdown entry point, metadata, tokens, design notes, selected screenshots and optional source. Include a version and hash inventory. Resolve local imports, CSS URLs and dependencies. Block secrets and unlicensed redistribution, including screenshots where applicable.
- [ ] Implement npm run export -- --id <ID> --out <new-directory>. Generate standalone Next.js routes, localize assets and rewrite navigation. Copy only required dependencies. Refuse existing destinations and fail explicitly on unresolved files.
- [ ] Test a fresh client brief with a repository-aware agent and a second run using only the portable pack. Compare typography, spacing, mobile composition and interaction behavior. Record what the agent missed in DESIGN.md.

**Exit** — The exported project builds outside the repository, with no library imports or preview URLs. Compare the same routes at mobile and desktop widths. Confirm source templates remain unchanged.

## 7. Grow the library

- [ ] Add two deliberately different designs, including a second design in the pilot niche. Compare composition, typography, image treatment and navigation before approving further batches.
- [ ] Benchmark search against 1,000 synthetic summaries. Track initial JS, indexing time, build time and Git asset growth. Add Fuse.js if search needs typo tolerance. Consider independent preview builds only if measured build cost warrants them.
- [ ] CI runs npm ci, validate, index, lint, typecheck, tests, build and preview smoke checks on Linux. Check filename casing and run CLI tests on Windows. Keep the library private. Review asset permissions before any deployment.

**Release test** — Starting with one ID, a new agent can locate the design, recreate a different brand in a separate folder, and demonstrate the intended desktop and mobile behavior without modifying the reference.
