# Design Vault • Five motion studies

Reviewed the full visual timeline at four samples per second. Times are approximate clip seconds. The angled laptop screens occupy only part of the video. Desk, hands and lighting outside the screens are presentation elements. The recording cannot establish live scroll input, model topology, texture sizes, original prompts or a production stack. Assets describe visible appearance. Methods are proposals.

## 1. [Ember](https://www.pinterest.com/pin/64880050878603321/)

486×864 · 24 fps · 9.96 s

0–2 oversized serif recedes over coals. 2–4 meat gathers around vertical spit. 4–6 horizontal skewer crosses grill and bridges to bread. 6–8 sauce lands. 8–10 bread folds around filling.

**Visible details** — Charred edges, translucent smoke, warm fire rim, irregular sear, herbs, viscous sauce and pliable flatbread.

**Suggested build** — Render folding and sauce as one sequence. Align skewer across the background swap. Keep sparks away from type.

## 2. [Theora](https://www.pinterest.com/pin/1149473504930350095/)

720×1280 · 24 fps · 10 s

0–2 tin and steaming cup. 2–3 split cream panel with drifting leaves. 3–4.5 kettle pours. 4.5–6 three packs. 6–8 lid lifts and leaves scatter. 8–10 centered story and footer.

**Visible details** — Forest green, brass lid, porcelain, loose leaves, translucent amber stream, restrained serif.

**Suggested build** — Use layered leaves at two depths. Render pour separately. Lock label geometry and use the same tin for collection and lid reveal.

## 3. [Fragrance](https://www.pinterest.com/pin/1026961521308501664/)

720×1280 · 24 fps · 10 s

0–1.5 amber bottle in diagonal light. 1.5–2.5 three collection cards. 2.5–4 atomizer mist. 4–5 notes still life. 5–6 horizontal shift to light product cards. 6–7.5 crossing gold trails. 7.5–10 CTA and footer.

**Visible details** — Thick refractive glass, amber fill, metal neck, dark cap, mist, raw ingredients, thin illuminated ribbons.

**Suggested build** — Use a fixed bottle plate with separate mist and front/back ribbon masks. For interactive orbit use calibrated physical glass and environment reflections.

## 4. [Coffee](https://www.pinterest.com/pin/1086000897683087422/)

720×1280 · 24 fps · 8 s

0–1.5 warm cafe hero. 1.5–3.5 glass stays visible as cream editorial section passes behind. 3.5–5 tan stage, milk splash and beans. 5–8 ice and dark liquid arc around glass.

**Visible details** — Latte art, clear handle, glossy roasted beans, translucent ice, textured foam and backlit droplets.

**Suggested build** — Pin glass with stable rim position. Separate foreground and rear splash passes. Pre-render fluid motion and vary bean scale with depth.

## 5. [Melt](https://www.pinterest.com/pin/1110629958151693428/)

720×1280 · 30 fps · 6.37 s

0–1.5 cookie tips toward horizontal. 1.5–2.5 chocolate lands. 2.5–3.5 marshmallow descends. 3.5–4.5 upper cookie lands. 4.5–5.5 stack compresses. 5.5–6.37 plated finish.

**Visible details** — Craggy crumb, chocolate bevels, soft marshmallow, matte plate, directional shadows. Cream, cocoa and caramel bands with heavy condensed type.

**Suggested build** — Use transparent layers from one camera and render the initial tilt. Anchor stack on right. Tighten contact shadows on impact. Compress filling only.

## Public workflows and exact prompts

These are independently published examples. None of the five pin descriptions verified an original prompt or named a confirmed production pipeline.

- [Scroll Animation Workflow](https://github.com/mmsample97/scroll-animation-workflow) describes Whisk stills → Flow video → extracted frames → implementation brief. Exact invocation “Plan a scroll animation for my website from two still frames.” This is a planning plugin.
- [CineRitual generate-prompts](https://github.com/tech-maxara/cineritual/blob/main/.skills/generate-prompts.md) supplies paired still and motion prompts. Exact Runway/Pika example “Smooth camera push-in from first frame to last frame, 3-5 seconds, cinematic motion, no cuts, elegant transition, maintain lighting consistency”. Its [framework](https://github.com/tech-maxara/cineritual) converts video to frames. An “8k” prompt keyword provides no evidence of output resolution.
- [brief2motion](https://github.com/qualixar/brief2motion#write-a-good-brief) specifies object, motion, copy, inputs, appearance, stack and tests. Exact example “Images: none yet. Build the radio in code.” See the [perfume example](https://github.com/qualixar/brief2motion/tree/main/examples/copper-no-7) for particle assembly.
- [Official GSAP skills](https://github.com/greensock/gsap-skills) document gsap-timeline for sequencing, gsap-scrolltrigger for pin and scrub, gsap-react for lifecycle and gsap-performance for rendering. [ScrollTrigger API](https://gsap.com/docs/v3/Plugins/ScrollTrigger/) covers scrub, pin and refresh. [frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) covers subject-specific typography and composition. These are optional upstream resources. No third-party skill is installed by this package.

## Original production prompts for Design Vault

**Coffee asset pass**

Use the approved glass photo as identity reference. Lock the rim at 62% width and 46% height in a wide cafe composition. Preserve the handle silhouette and latte rosette. Warm backlight from upper left, tan seamless background. Keep left third empty. Deliver a clean background, isolated glass and shadow, then matching rear milk arc and foreground coffee droplets. No text, laptop or hand. Render a dedicated portrait composition with glass below the headline.

**Cookie motion pass**

Hold the camera and key light fixed. Begin with one horizontal cookie. Land a chocolate square, a single marshmallow, then the matching top cookie, in that order. Pause briefly after each contact. The filling compresses under the final load. Preserve crumb landmarks and chocolate corners. End on a matte plate. Reject ghost pieces, hovering shadows and changes of viewpoint. If identity drifts, render separate layers and animate their transforms.

**Implementation pass**

Use one sticky stage and native scroll. Map normalized progress to labelled beats with reversible motion. For a sequence select round(progress × (frameCount − 1)), decode a bounded window near that index, and keep the last good frame while waiting. Keep HTML controls usable during loading. Release the stage before checkout. On reduced motion show an informative still and the same copy in document order.

## Proposed acceptance tests

Start with an approved product master. Inspect the largest rendered crop at actual desktop and mobile sizes. Target 2 source pixels per CSS pixel for the hero where practical. Compare silhouette, type, reflections, light direction and shadows at each landing. Reject label drift, clipping, halos, duplicate objects and sliding contact points. Check forward and reverse at 390 and 1440 CSS pixels, plus keyboard navigation and reduced motion. Record device and performance trace. Aim for p95 frame time under 20 ms on the target desktop and fall back to lighter media when needed. These are targets, not measured site results.

## Local lookup and ingestion

Run from the root on Node 24 after npm ci. These operations use local files only.

```sh
node scripts/motion.ts "iced coffee"
node scripts/motion.ts --id melt
node scripts/motion.ts --source https://pin.it/1hTZGZM6D
node scripts/motion.ts --check recording.mp4
node scripts/motion.ts --save recording.mp4 notes.json
node --test scripts/motion.test.mjs
```

Lookup scores distinct matching words. Ties return IDs. Use the product name or explicit ID to narrow a mix. A known link reuses the recorded study without checking whether the remote content changed. SHA-256 matches identical bytes only. Re-encoded copies can have different hashes. No raw media is stored by the CLI.

On a miss, review the clip once and supply notes using [coffee.json](coffee.json) as the shape, omitting sha256. The CLI computes it. Use unique lowercase IDs, single-word tags, public source links without tracking and short prose. Keep observations separate from proposed methods. Do not include private links or personal data. A repeated file returns its existing ID. Conflicting IDs and sources fail without overwriting files. Review and commit the new JSON. To revise a known entry edit the existing notes and rerun tests.
