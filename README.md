# DesignVault

## Client Studio

Open [the setup and workflow guide](docs/CLIENT-STUDIO.md) to enable /studio for prospect discovery, audits, demos, proposals, client review and handover. Template files remain authoritative for the library. Client Studio adds a separate SQLite database and protected API.

## Reference library
A private, file-based library of multi-page websites for Saad's AI-assisted client work. Each reference owns its visual language, code and assets.

The first working version includes a gallery, draft generator, registry, responsive inspector and reference prompt builder. See the [backlog](PLAN.md) and [template contract](CONTRACT.md).

## Design research

Browse the [20 niche briefs](research/README.md) or load the [AI-readable catalog](research/catalog.json). Match a niche, pick one proposed direction, and verify any external visual references before implementation.

## Scroll-driven drafts

Read the [Studio V2 workflow](docs/STUDIO.md). Open the [Dunk Club draft](templates/cookies/dunk-club/DESIGN.md) at `/preview/COO-001` or [view the homepage capture](public/previews/COO-001/home.webp). It includes eight homepage sections, three flavors, a guide and an editable box.

In Codex, try `$design-vault Create a draft for an iced latte bar in Karachi with a menu CTA`. For research only, try `$design-vault Save this new reference for later without creating a draft`.

After npm ci, run `node scripts/motion.ts "iced latte"` for one compact profile. The [motion studies](research/motion/README.md) explain sources, limits and ingestion. Run `node --test scripts/motion.test.mjs` for the focused suite.

## Featured draft

Open Folio at `/template/DMA-001` on your running local app or [review the homepage capture](public/previews/DMA-001/home.webp). The [agency template](templates/agency/folio/DESIGN.md) includes two fictional case studies and a browser-only brief download. Use DMA-001 in the CLI examples below to export it.

## Template authoring

Start with the [creation guide](docs/TEMPLATE-CREATION.md). Plan the [reference research](docs/REFERENCE-RECREATION.md), [design system](docs/DESIGN-STANDARDS.md) and [originality review](docs/ANTI-GENERIC-RULES.md). Follow the [asset](docs/ASSET-GUIDELINES.md), [motion](docs/ANIMATION-STANDARDS.md) and [responsive](docs/RESPONSIVE-STANDARDS.md) guides. Finish with the [release checklist](docs/QUALITY-CHECKLIST.md).

## Target workflow

1. Browse by niche and visual style. Review the same page at desktop and mobile widths.
2. Choose one primary template ID and optionally select sections from other references.
3. Give a coding agent the ID and repository access, or export a portable context pack.
4. Build in a separate client folder. Review the result against the reference at both widths.

An ID only resolves inside a copy of this library. An external AI needs the actual files or a compatible attachment.

## Architecture decision

Use one Next.js App Router project with strict TypeScript and npm. Local files are authoritative. Generate a lightweight index for search and a static import map for rendering. Use on-demand scripts for capture and export. No database, separate API, queue or always-on worker.

The initial scope covers frontend references with local demonstration data. Checkout, booking and other live integrations belong to client projects.

## Run locally

Use Node 24 and npm. In a fresh clone run:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Open Drafts → Offset Press to inspect AGE-001, the three-page pilot. The published collection starts empty. In another terminal run:

```sh
npm run create -- --industry real-estate --slug aurelia
```

Open Drafts and select the new entry. Creation writes a minimal editable homepage, layout, manifest and notes. The default prefix comes from the first three industry letters. Supply --prefix REA to override it. Keep IDs stable. Edit the files in templates/real-estate/aurelia, then run npm run index after manifest changes. Restart dev if new modules are not picked up. Use npm run validate for metadata and file checks.

## Authoring

Use default exports for layouts, pages and sections. Declare every page in template.json. Use prefixed Tailwind v4 utilities and local CSS Modules in new templates (see docs/TEMPLATE-CREATION.md), and the url and asset helpers in lib/model.ts for navigation and media. Public files are served even for drafts, so keep this workspace private. Only import trusted code.

tokens.json requires colors (six-digit hex values) and fonts (family names). Optional maps include typography, spacing, grid, radius, breakpoints and motion. Each entry becomes a scoped CSS variable such as --spacing-edge. Use literal media queries for breakpoints. Asset records use path relative to public/templates/ID, origin, author, license, redistribute and clientUse. Optional gallery artwork lives at public/previews/ID/home.webp. After manual design and licensing review, change status to published and reindex. Review gates are not yet automated.

## Verify

Run npm test, npm run lint, npm run typecheck and npm run build. For browser tests install Chromium with npx playwright install chromium or set CHROMIUM_PATH to a local executable, then run npm run e2e after building.

## Explore and reuse

Open /explore to filter source by template, type and keyword. Section roots need data-section="key" for capture and id="section-key" for deep links. Register components as objects with key, file and section in template.json. Put id="component-key" on the first instance within the linked section. Only register code safe to view in the private dashboard.

## Capture

Install Chromium with npx playwright install chromium. Run npm run build and npm start from the current checkout, then in a second terminal run:

```sh
npm run capture -- --id AGE-001 --port 3000
npm run index
```

The CLI checks overflow, image decoding, runtime errors and serious or critical axe violations. It writes page and section WebPs at 1440, 768 and 390 pixels under public/previews/ID. Successful routes resume by content hash and browser version. Pass --force after changing shared rendering code. Use a fresh production build for fidelity. Review the Git diff before committing replacement captures.

## Export locally

```sh
npm run pack:ai -- --id AGE-001
npm run export -- --id AGE-001
```

The first command writes exports/AGE-001-context.zip with source, design notes, asset records, available captures and an integrity inventory. Read START-HERE.md after extraction. The second creates an independent Next.js project in exports/AGE-001. Run npm install and npm run build inside it. Both commands refuse existing outputs. Use --out with a fresh ZIP path or project directory to keep another version.

Keep imports relative within the template except for url and asset from lib/model. List runtime packages by name in dependencies and install them in the root project. Export uses those declarations. Keep media under public/templates/ID and list every file in assets.json. Use owned source and only assets cleared for redistribution and client use. The checks rely on accurate declarations. Review exported files for sensitive content and rights before sharing. The pilot uses fictional projects and a demonstration email address.
