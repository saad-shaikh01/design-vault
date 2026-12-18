# ARC-001 motion

| data-motion | Purpose | Range | Reverse | Reduced motion |
| --- | --- | --- | --- | --- |
| doorway | Enter the site | 1.4s on load, slot to full bleed | n/a | Static full image |
| walkthrough | Move from hill to living room | 520vh pinned. Stops at 0, .24, .43, .63 | Frame index follows scroll | Four captioned stills in normal flow, no canvas |
| aperture-door / slot / arch | Open each project like its doorway | viewport pass, complete at about 48% | Closes on scroll up | Fully open, no scale |
| process-line | Show order of stages | viewport pass | Line retracts | Full line |

Camera path keyframes live in animations/studio.py (render) and data/site.ts (plan marker). Keep both in step.

Loading: frame 1 is a CSS background poster. The player keeps a window of 5 frames each side and draws with object-fit cover. A frame is drawn once it has loaded, so a fast scroll can hold the previous frame briefly.

Keyboard: page scroll keys drive the walk. Stop buttons jump to each beat. Plan viewpoints, sample radios, filters, site conditions, the outside/inside range (arrow keys) and the enquiry steps are native controls. Escape closes the mobile menu and returns focus.

Mobile: the walk crops the 16:9 frames to the centre, the plan moves above the captions, apertures use 62svh.

Render: `blender -b --python animations/studio.py -- --scene villa --walk 1 --end 36 --w 1280 --h 720 --samples 24 --out DIR`
