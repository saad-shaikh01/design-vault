# DesignVault Studio

Use `$design-vault Create a draft for an iced coffee shop in Karachi with a pickup menu` inside this repository. Codex translates the request into an original brief, builds the pages and evaluates the new renders. Node handles deterministic file work. A plain shell command alone will not design a new site or train a model.

## Setup

Use Node 24, npm ci and `npx playwright install chromium ffmpeg`. CHROMIUM_PATH can select a system Chromium. The frames command also needs a system FFmpeg with WebP encoding. Local work, originals, video and private notes belong in the ignored .studio folder. Treat project scripts and Blender files as trusted code. Run one writer at a time. Do not commit API keys or customer media.

## 1. Research

Use the [motion lookup](../research/motion/README.md) first. It recognizes five studied clips by SHA-256 and saved URL aliases. Only new media needs analysis. Changed encodings and unsaved redirects can miss. Never use reference artwork as a client asset.

The separate [demo index](../research/studio/demos.json) contains 34 Codrops scroll examples. On 2026-12-18 UTC the collector used the public Codrops GitHub repository descriptions and README links and checked HTML titles at the demo URLs. The descriptions are author metadata or labeled inferences. Links and titles establish discoverability only. No blanket runtime, licensing or quality claim is made. `npm run studio -- examples "sticky stack"` returns at most two entries. Inspect the chosen source and license before adapting any code. Do fresh buyer and competitor research for every new business.

## 2. Artwork

Start with original product geometry or an approved image. Establish key light, viewing angle, scale, surface response, contact points and foreground occlusion. Inspect the cutout on light and dark backgrounds and at its largest screen crop. A 2x source is a useful target. Reject damaged labels, plastic looking food, repeated geometry, unstable perspective, clipped edges and generic primitive substitutes even when file checks pass.

Use [the benchmark recipe](../research/studio/dunk-assets.json) as a schema. Its three original PNG sheets were local to the generation session. The finished WebPs are committed. New projects should use their own input paths. Each source may specify a pixel crop as [left, top, width, height]. Set bounds per intended use. The example writes to an existing draft ID.

```sh
npm run studio -- assets .studio/shots.json COO-001
npm run studio -- frames .studio/original.mp4 24
blender -b --disable-autoexec .studio/product.blend --python-exit-code 1 -P scripts/studio/render.py -- --start 1 --end 48 --samples 96
```

Assets tries up to three ordered candidates, rejects insufficient resolution, flat images and invalid alpha, then tries WebP qualities 94, 87 and 80 within the byte budget. A successful file is atomically replaced. Results are hashed and resumable. For a visual failure, replace or reorder that shot's candidates. Record origin, author and permission flags in assets.json. No automatic rights approval.

Optional paid generation uses OpenAI Images only with explicit `--generate` after the ID and OPENAI_API_KEY supplied by the environment. Load a private .env into the process if needed. The provider receives the shot prompt. A missing candidate slot can make a paid request, up to three generated candidates per shot with bounded 429 retries. Successful replies are cached. No automatic retry on ambiguous network failures. The provider path was tested with a mock. The benchmark used the built-in image tool. For Flow or Veo, supply a cleared video export locally. No account integration is required.

Frames caches 2–600 WebPs per clip and rate with integrity hashes. Blender renders a packed scene with a camera in Cycles, transparent PNG output and a per-frame cache. This build disables denoising for compatibility. Bake simulations and pack inputs before rendering. Move only the cleared frames you need into the manifest. Never ship source recordings by default.

## 3. Motion

The portable [kit](../scripts/studio/kit) includes progress tracking, beat sampling, layer landings, camera paths, SVG path sampling and mask reveals, staggered text, horizontal rails, pointer tilt, exploded views, particle positions, an image-sequence player and a GLSL liquid transition. Use `track(node, paint)` for a sticky stage or pass the third argument `"pass"` for an ordinary viewport crossing. Return its cleanup from the React effect. The sequence player expects a sized canvas and ordered local frame URLs. Call seek with normalized progress and close on unmount. Keep a poster behind it.

For real orbit, pass a Three.js camera to frameProduct. For the wipe pass two textures to liquidWipe, use its options in THREE.ShaderMaterial on a 2×2 plane with frustum culling disabled, call seek and render on progress. Dispose resources owned by the host. Add any renderer and its required types to the project and standalone dependencies only if used. The bakery uses layered assets and a CSS perspective box.

## 4. Plan and author

Copy the shape of [dunk.json](../research/studio/dunk.json) for the new brief. Every story row is an ID, a unique customer question and a visual or interaction that answers it. Default to 8–12 purposeful home sections and 5–10 routes. A reason in exception supports a genuinely different scope. Never pad the page.

```sh
npm run studio -- plan research/studio/dunk.json
npm run studio -- start .studio/brief.json
```

Plan combines the matched study, two demo suggestions, saved preferences and a prompt per beat in .studio. Start scaffolds a new ID or resumes the same draft, copies missing motion helpers and indexes. Preserve existing work. Remove unused helpers in a finished template. Follow [template authoring](TEMPLATE-CREATION.md) to implement and register the design. Add data-motion on each major animated region for audit. Keep a distinct reduced-motion composition.

## 5. Review and repair

```sh
npm run studio -- verify research/studio/dunk.json 3421
npm run studio -- gate research/studio/dunk.json research/studio/dunk-review.json
```

Verify builds and serves the current tree on loopback, audits the homepage at six widths, records forward and reverse passes at 390 and 1440, captures every route and section at three widths with the vault axe checks and reindexes. It replaces captures for this ID. Use audit instead of verify only with a matching production server and existing captures. Check recorded p95 separately from an unrecorded run. Recording and CPU contention can change the result.

Inspect the new images and videos. Independently write a review using the schema of [dunk-review.json](../research/studio/dunk-review.json), the current audit hash, concrete notes and blockers. Score assets, art direction, motion, typography, responsiveness and performance out of 100. Their respective weights are 25, 20, 20, 15, 10 and 10 percent. Gate checks hashes, capture integrity and ratings. It requires 90 overall, 80 per category and no blockers. This is a reviewer rubric. It cannot prove visual excellence. The audit hash ties feedback to the local brief, template and media. Run pack:ai as well to detect stale capture revisions.

For failed checks the agent fixes the affected code or artwork then repeats verification and review, up to three revisions. Save a local version before edits. The review log records the highest passing hash. Recheck any restored version before delivery. Never inflate scores, discard user edits or publish to pass a check. Complete the [release checklist](QUALITY-CHECKLIST.md) including exports and browser interactions.

## 6. Taste memory

Use `npm run studio -- prefer "One shadow direction across product plates"` or `npm run studio -- avoid "Tiny placeholder product renders"` for explicit user feedback. Matching text is moved between lists without duplicates. Keep the 24 entries per list concise. Never store secrets or infer new preferences from unreviewed output.

## 7. Benchmark

[COO-001](../templates/cookies/dunk-club/DESIGN.md) is a fictional bakery draft. Visit /preview/COO-001 and try keyboard flavor selection, touch, reverse scrubbing, box edits and local list download. The machine tests are `npm test`, `npm run test:studio` and `npm run e2e`. Keep drafts private pending design and licensing review.
