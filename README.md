# DesignVault

A private, file-based library of multi-page websites for Saad's AI-assisted client work. Each reference owns its visual language, code and assets.

The first working version includes a gallery, draft generator, registry, responsive inspector and reference prompt builder. See the [backlog](PLAN.md) and [template contract](CONTRACT.md).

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

Open http://localhost:3000. The library starts empty. In another terminal run:

```sh
npm run create -- --industry real-estate --slug aurelia
```

Open Drafts and select the new entry. Creation writes a minimal editable homepage, layout, manifest and notes. The default prefix comes from the first three industry letters. Supply --prefix REA to override it. Keep IDs stable. Edit the files in templates/real-estate/aurelia, then run npm run index after manifest changes. Restart dev if new modules are not picked up. Use npm run validate for metadata and file checks.

## Authoring

Use default exports for layouts, pages and sections. Declare every page in template.json. Use local CSS Modules, and the url and asset helpers in lib/model.ts for navigation and media. Public files are served even for drafts, so keep this workspace private. Only import trusted code.

The current tokens.json format has two maps, colors (six-digit hex values) and fonts (family names). Asset records use path relative to public/templates/ID, origin, author, license, redistribute and clientUse. Optional gallery artwork lives at public/previews/ID/home.webp. After manual design and licensing review, change status to published and reindex. Review gates are not yet automated.

## Verify

Run npm test, npm run lint, npm run typecheck and npm run build. For browser tests install Chromium with npx playwright install chromium or set CHROMIUM_PATH to a local executable, then run npm run e2e after building.

## Scope

PLAN.md tracks the target architecture. The initial implementation uses a generated TypeScript catalog and lazy import map. The inspector copies a prompt referencing local files. Screenshots, token CSS generation, automated publishing checks, standalone export and portable AI packs remain future work.
