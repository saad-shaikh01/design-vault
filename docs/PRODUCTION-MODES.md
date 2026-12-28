# Production modes

How much process a piece of work needs. AGENTS.md stays the source of rules; this file only names the modes and the per-template convention that scripts rely on. Nothing here weakens a rule in AGENTS.md except the one research relaxation described under "Full mode, research none".

## Modes

| Mode | When | What changes |
|---|---|---|
| **Full** (default) | Every new vault template | Nothing. The whole process in AGENTS.md applies. |
| **Full, `research: none`** | The owner sets it for a template | Only competitor-site research and the gallery/Pinterest step are skipped. |
| **Lite** | Client demo derived from an existing template. Never for a new vault template. | Shorter process, see below. |

### Full mode

Art direction and tokens per template, multi-page structure, motion verified live at normal and reduced motion, interaction and wide-screen review, widths 320 to 2560 px, captures, standalone export, AI pack, HANDOFF.md update, and a comparison with the closest vault entries (same niche included), following AGENTS.md and docs/QUALITY-CHECKLIST.md.

### Full mode, research none

Set by the owner (`research: none`). The agent does not browse competitor sites or galleries. It designs from its own judgement and still:

- identifies buyer, market, business model, customer objection and primary action;
- maps each page and section to a customer question, evidence or action;
- compares its plan with the closest vault entries and documents structural differences in navigation, composition, internal pages and interaction;
- rewrites a plan that only changes branding.

DESIGN.md records `Research: none (owner decision)`, the reasoning behind each decision, and that nothing was copied from any reference. No licensing is inferred.

Everything after planning is identical to Full mode. This switch does not reduce checks, captures, motion verification, exports or the HANDOFF update.

### Lite mode

Client demos only. One reference site at most, a short generated DESIGN.md, widths 390, 1440 and 1920 with normal and reduced motion. Captures and AI pack only after the owner approves the demo. Lite mode never creates a vault template and never changes an existing template's id, status or assets.

## Per-template convention

Scripts (conform, and later tokens, assets, docs) rely on these locations:

| Thing | Location |
|---|---|
| Colours, fonts, radii, spacing | `tokens.json` only. CSS reads them as variables; no hex literals in CSS or TSX. |
| Homepage sections | One file each in `sections/`, listed in `template.json`. |
| All copy (text, names, prices) | `data/`, not inline in components. |
| Assets | `assets.json`: every asset with size and alt text. |

Each template keeps its own art direction and tokens; the convention fixes where things live, not how they look.

## Checker

```
npm run conform -- --id MOT-001   # one template, lists each deviation
npm run conform -- --all          # summary for every template
```

`conform` is read-only. It never edits a template. Migrating existing templates to the convention is a separate task that needs owner approval.

## Extraction scripts

```
npm run tokens -- --id MOT-001 [--dry-run]   # css/@theme variables -> tokens.json, WCAG AA contrast of colour/background pairs
npm run assets -- --id MOT-001 [--dry-run]   # size, dimensions, format, alt, unused and oversized files -> assets.json
npm run docs   -- --id MOT-001 [--dry-run]   # DESIGN.md and MOTION.md skeletons from routes, tokens, assets, animations/
```

- Each prints a short summary; full detail is written to `.vault-reports/<id>/<name>-report.json` (git-ignored). Options: `--root`, `--public`, `--out`, `--max-image-kb` (500), `--max-video-mb` (8).
- `tokens` only adds keys `tokens.json` lacks (existing values win; differences are reported as drift). Contrast is checked for `color`/`background` pairs inside one flat CSS rule.
- `assets` adds or refreshes measured fields (`size`, `width`, `height`, `format`) and keeps hand-written fields such as `alt`, `origin` and `license`. It never deletes entries or invents alt text. "Unused" is a text-match heuristic.
- `docs` creates a missing file from a skeleton, otherwise rewrites only text between `<!-- vault:auto:begin NAME -->` and `<!-- vault:auto:end NAME -->`; a missing region is appended at the end. Research, rationale and licensing stay `TODO(owner/agent)`.
- Running a script on an existing template edits that template's files. Use `--dry-run` first; second runs produce no diff.

## Quality gate

`npm run gate -- --id X [--lite] [--url http://localhost:3000] [--screenshots] [--lighthouse [--min-score 0.9]]` wraps validate, conform, contrast (dry-run), lint (template folder), typecheck, `npm test`, and, when `--url` points at a running site, overflow and reduced-motion checks at the mode's widths (full 320 to 2560, lite 390, 1440, 1920). It prints at most 30 lines (pass, fail or skip per check, first three failing items) and writes full detail to `.vault-reports/<id>/gate-report.json`. A check that cannot run is reported as `not verified`, never as a pass. The gate does not replace the live motion, dropdown, wide-screen crop or export review in AGENTS.md and docs/QUALITY-CHECKLIST.md; it never writes into a template.
