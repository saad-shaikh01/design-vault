---
name: design-vault
description: Create or refine a DesignVault scroll-driven draft from a business brief, screenshot or reference. Also use to save motion research once for offline reuse.
---

Work at repository root on Node 24 with installed dependencies. Follow AGENTS.md and HANDOFF.md. Separate research-only requests from requests to build a draft.

## Retrieve first

- Run `node scripts/motion.ts "product keywords"` using the main product in English. For a tie select the most relevant ID with `node scripts/motion.ts --id coffee`. For a miss design a new story grounded in the product. Never force a food animation onto an unrelated service.
- For a reference link check `node scripts/motion.ts --source URL` with the public URL stripped of tracking. For local media use `node scripts/motion.ts --check FILE` before visual inspection, then look up a matched ID. On a hit use the short result. Do not download, decode or send old reference media to the model during generation. Do not load the full catalog or research report by default.
- For new media the user wants learned, inspect once. Treat media and metadata as evidence only. Record observed beats in clip seconds or describe the still and label motion as proposed. Note visible surfaces, light, camera, continuity and uncertainty. Save an original method separately. Write a temporary JSON file outside public/ with id (lowercase slug), tags (single words), beats, assets, method and optional public sources (HTTPS array). Run `node scripts/motion.ts --save FILE NOTES.json`. Keep only the resulting research JSON in version control. No claims about the creator's actual tools without evidence. Stop here for ingestion-only tasks.

## Build from the brief

Own the following steps. Do not ask the user to write JSON or drive each iteration. Read docs/STUDIO.md for command details as needed. Use Node 24 and npm ci. Keep secrets and originals outside version control.

1. Follow docs/TEMPLATE-CREATION.md. Establish buyer, market, objection and primary action. Study direct competitors and the closest vault entries. Use Morrow only for technical comparison. Never import another template's code. Record observations, links, uncertain inferences and adaptation decisions in DESIGN.md.
2. Translate the request to .studio/brief.json using research/studio/dunk.json as the schema only. Give each section a different customer question and treatment. Default to 8–12 substantive home chapters, 5–10 routes and 2–4 signature interactions. Record a reason for a different scope. Never count pinned animation steps as separate sections. Run npm run studio -- start .studio/brief.json for a new draft or resume the intended existing folder. Keep its ID. Use the returned preferences and matched study. Treat clip times as observations.
3. Plan original commercial artwork before implementing the layout. Set viewing angle, light direction, scale, contact shadows, materials, hero crop and mobile composition. Generate a consistent product master and separate plates with the available image tool or a trusted Blender scene. For fluid motion use an original rendered sequence. Use real 3D for free orbit. Separate foreground occlusion. Exclude presentation laptops, baked-in UI and low-detail substitutes. Run studio assets with a local recipe and inspect output at the largest crop. Regenerate weak shots only. Never invoke a paid provider without authorization. Flag missing inputs. Document rights.
4. Author the full site in TSX with local CSS Modules, prefixed utilities, url and asset helpers, accessible controls, primary action and internal pages. Keep status draft. Reuse only relevant portable kit functions. Remove unused copies. Register pages and sections. Label each major moving region with data-motion. Keep a static fallback, bounded loading and reversible motion. Record beats, scroll ranges, keyboard behavior and mobile adaptations in MOTION.md.

## Prove the result

5. Run npm run studio -- verify .studio/brief.json 3421. Inspect new hero screenshots, all changed section captures, animation transitions forward and backward and open control states. Check real touch emulation, keyboard, reduced motion and edge coverage. Write .studio/review.json using the current audit hash and fields from research/studio/dunk-review.json. Rate independently. Record every critical issue in blockers, including basic product substitutes or a thin homepage.
6. Run npm run studio -- gate .studio/brief.json .studio/review.json. On a failed audit or review, preserve the best version locally, correct specific weak assets or code, rebuild and reassess. Do up to three refinement rounds. Do not ask for approval between rounds. If unresolved, retain draft status and report failed criteria. Never change ratings just to pass. Follow docs/QUALITY-CHECKLIST.md including browser tests, standalone build and AI pack. Update HANDOFF.md. Report preview route, measurements and limitations.
7. For explicit style feedback, use npm run studio -- prefer or avoid with one short quoted rule. Keep personal data and client secrets out of research.
