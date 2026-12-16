# Morrow / motion score

Pinterest 1026961521308376956, 10.05 s at 24 fps, reviewed at thirds of a second. Ignore the desk, laptop and oblique outer viewpoint. The inner camera appears nearly frontal with a mild downward look, warm side light, cream paper and rust type. Exact lens, input timing and implementation are unknown. The central axis connects anticipation to mechanism, extraction and choice.

Use Blender Cycles transparent plates under a fixed orthographic camera, with HTML lettering behind and deterministic canvas particles in front. Track down the stack by translating the planes at different depths. Hold perspective within each appliance. No synthesized rotation.

| Scroll  | Film cue | Direction                                                                                                                             |
| ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 0–16%   | 0–1.5s   | Split display type brackets an open glass hopper. Accelerate roasted beans into its pile as lettering rises.                          |
| 16–36%  | 1.5–3s   | Track down the charcoal mill. Pull the two casings sideways revealing brass and steel. Stretch grounds down into the following plane. |
| 36–61%  | 3–6s     | Peach light. Bring fluted cone up to center, introduce a curved spout from right, exchange dry grounds for a narrow water arc.        |
| 61–82%  | 6–8s     | Follow amber thread to glazed cup. Concentric ripples mark the impact.                                                           |
| 82–100% | 8–10s    | Clear to morning cream. Fan three roast packs behind the cup, resolve to shop link.                                                       |

On portrait screens lift type above the action, narrow the split and shorten travel. Map positions to normalized sticky travel with smoothstep ramps. No elapsed time or playback.

## Editing and budgets

Change the copy in sections/Ritual.tsx. Keep chapters in DOM order and match their number to the stops in animations/direct.ts. Each 0.071-wide transition uses opposing vertical movement and opacity. The stage spans 530 svh including its pinned viewport, or 410 svh on narrow screens. Adjust the center, side and separation terms together. Each particle index has a stable phase. The water arc, coffee thread and three wave profiles are illustrative functions of progress, with no fluid solver. The pile and coffee surfaces are baked into their respective renders.

Run Blender 4.3 from an empty scratch folder with `blender -b -t 2 -P /absolute/path/to/animations/studio.py`. The repository keeps the Python source. Copy the ten resulting WebP plates to public/templates/COF-001. The mill, shells and dial use the same projection so the layers register. Geometry uses revolved profiles, beveled housings, a grooved mesh bean, swept curves and area lights. Avoid changing the orthographic scale for just one housing. The kettle uses a wider projection to retain its entire silhouette.

Nine plates serve the story. The Noon bag loads only in commerce. Canvas pixels are limited to 2048 by 1440, at most 2x desktop or 1.5x mobile. Rendering runs on scroll, load and resize with a single scheduled frame. A CSS composite holds the first shot while loading. Missing assets or a missing 2D context collapse the timeline and leave navigation and the shop link. Reduced motion holds the opening. No WebGL context or video decoder is needed.

## Verification

Headless system Chromium on a two-CPU cloud host, isolated production app, 120 scheduled frames per viewport over one forward and reverse pass. At 1440 × 900 the median interval was 16.7 ms, mean 24.0 ms and 95th percentile 66.7 ms. At 390 × 844 the median was 16.7 ms, mean 17.4 ms and 95th percentile 16.8 ms. Desktop stalls remain possible. These are requestAnimationFrame intervals, not hardware display measurements. A separate concurrent browser run reported 8.6 MB used JavaScript heap at one sample, excluding GPU and decoded surfaces.

Inspected the timeline at tenths plus 26%, 35% and 78%. Checked refresh, reverse movement, keyboard, simulated wheel and touch, back navigation, reduced motion and a blocked cone asset. Checked widths from 320 through 2560 px. Physical trackpads and real mobile devices remain untested.
