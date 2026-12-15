# DesignVault

A private, file-based library of multi-page websites for Saad's AI-assisted client work. Each reference owns its visual language, code and assets.

**Planning stage.** Start with the [implementation backlog](PLAN.md) and [template contract](CONTRACT.md). No app or production templates have been created yet.

## Target workflow

1. Browse by niche and visual style. Review the same page at desktop and mobile widths.
2. Choose one primary template ID and optionally select sections from other references.
3. Give a coding agent the ID and repository access, or export a portable context pack.
4. Build in a separate client folder. Review the result against the reference at both widths.

An ID only resolves inside a copy of this library. An external AI needs the actual files or a compatible attachment.

## Architecture decision

Use one Next.js App Router project with strict TypeScript and npm. Local files are authoritative. Generate a lightweight index for search and a static import map for rendering. Use on-demand scripts for capture and export. No database, separate API, queue or always-on worker.

The initial scope covers frontend references with local demonstration data. Checkout, booking and other live integrations belong to client projects.
