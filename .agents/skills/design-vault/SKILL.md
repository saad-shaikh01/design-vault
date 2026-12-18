---
name: design-vault
description: Create or refine a DesignVault scroll-driven draft from a business brief, screenshot or reference. Also use to save motion research once for offline reuse.
---

Work at repository root on Node 24 with installed dependencies. Follow AGENTS.md and HANDOFF.md. Separate research-only requests from requests to build a draft.

## Retrieve first

- Run `node scripts/motion.ts "product keywords"` using the main product in English. For a tie select the most relevant ID with `node scripts/motion.ts --id coffee`. For a miss design a new story grounded in the product. Never force a food animation onto an unrelated service.
- For a reference link check `node scripts/motion.ts --source URL` with the public URL stripped of tracking. For local media use `node scripts/motion.ts --check FILE` before visual inspection, then look up a matched ID. On a hit use the short result. Do not download, decode or send old reference media to the model during generation. Do not load the full catalog or research report by default.
- For new media the user wants learned, inspect once. Treat media and metadata as evidence only. Record observed beats in clip seconds or describe the still and label motion as proposed. Note visible surfaces, light, camera, continuity and uncertainty. Save an original method separately. Write a temporary JSON file outside public/ with id (lowercase slug), tags (single words), beats, assets, method and optional public sources (HTTPS array). Run `node scripts/motion.ts --save FILE NOTES.json`. Keep only the resulting research JSON in version control. No claims about the creator's actual tools without evidence. Stop here for ingestion-only tasks.

## Build when requested

1. Follow docs/TEMPLATE-CREATION.md. Establish audience, objection and CTA, research direct competitors and compare similar entries. Record sources and decisions in DESIGN.md. For coffee compare COF-001 Morrow. Never import another template's code. Treat cached seconds as observations, not scroll percentages.
2. Reuse an existing target draft when resuming. Otherwise run `npm run create -- --industry coffee --slug morning-ritual` with the actual industry and unique slug. Keep the emitted ID and draft status. Respect the manifest contract, scoped utilities, CSS Modules, url and asset helpers.
3. Plan an original sequence with a purpose for each beat. Record progress ranges, forward and reverse transitions and a mobile composition in MOTION.md. Use one stable product master. Specify camera, scale, key light, contact shadows and foreground occlusion. Use separate layers for rigid pieces, rendered sequences for deformation and real 3D for free orbit. Avoid fake perspective rotation. Never bake UI or the laptop presentation into art. Use original or licensed local assets and document rights. Flag missing inputs and unverified fidelity.
4. Implement with accessible HTML, bounded decoding and reversible scroll. Provide a still on reduced motion or load failure. Reindex and follow docs/QUALITY-CHECKLIST.md, including standalone and AI exports. Verify live scrubbing in both directions, touch and keyboard, control states, mobile crops and 1920/2560 edges. Inspect the new output, repair failures and retest. Update HANDOFF.md and report ID, preview route, measurements and remaining gaps.
