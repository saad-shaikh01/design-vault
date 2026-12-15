# Building a DesignVault template

Start here for a new design or a new page. For a client adaptation, export to a separate folder and leave the reference unchanged.

## 1. Define the site

Write one sentence naming the visitor, their decision and the main action. Map the shortest useful journey from entry to outcome. Aim for 5–10 meaningful pages for full business sites when justified. The three-page [Offset Press pilot](../templates/agency/offset/template.json) shows the wiring for a compact site. Its visual choices belong to that studio.

Use the [reference workflow](REFERENCE-RECREATION.md) and [originality review](ANTI-GENERIC-RULES.md) before implementation. Record the chosen direction in DESIGN.md using the [design brief](DESIGN-STANDARDS.md).

## 2. Scaffold once

Use Node 24. Run npm ci on a fresh clone. From the repository root, for example:

```sh
npm run create -- --industry real-estate --slug cedar-house --prefix REA
```

Read the emitted ID and directory. On subsequent runs edit the same folder. Preserve IDs, including retired ones. Keep status draft during review. Use the [manifest contract](../CONTRACT.md) and [current schema](../lib/model.ts). Unknown fields fail strict validation. Keep research notes in Markdown.

### Styling new templates

The CLI imports `styles/tailwind.css` from the template layout. Keep this file name so export and AI packaging detect the toolchain. The stylesheet scans local TypeScript files and omits Preflight. Use literal, prefixed utilities such as `dv:grid dv:md:grid-cols-2 dv:gap-6`. Map dynamic choices to complete class strings so the compiler sees them.

Use the template's tokens via `dv:px-(--spacing-edge)` or `dv:bg-(--colors-paper)`. Keep brand values local. Set box sizing, heading margins, border styles and form defaults explicitly where needed. Put custom compositions, scoped resets, keyframes and complex selectors in locally imported CSS Modules. Avoid dashboard imports and global overrides. Existing CSS-only templates need no migration.

## 3. Connect pages, sections and components

- Give each route a default-exported TSX page and a concrete, lowercase path. Include exactly one home route. Let the shared template layout own navigation and footer.
- List each page's section keys in display order. Register each key once in sections. Each section root needs both data-section and an anchor ID. Render it once per page.
- Register reusable components with a file and host section. Put the component anchor on the first instance in that section. Test the deep link from /explore.
- Use relative imports inside the template. Import url and asset from lib/model via the correct relative path. Keep navigation and asset URLs portable. Declare extra runtime package names in dependencies and install them at the project root.

For example, these related entries belong in the corresponding arrays of template.json.

```json
{
  "pages": [{"path": "/", "file": "pages/Home.tsx", "sections": ["listings"]}],
  "sections": [{"key": "listings", "type": "portfolio", "file": "sections/Listings.tsx"}],
  "components": [{"key": "property-card", "file": "components/PropertyCard.tsx", "section": "listings"}]
}
```

```tsx
<section id="section-listings" data-section="listings">
  <article id="component-property-card">Cedar House</article>
</section>
```

## 4. Build and review

Follow the [asset](ASSET-GUIDELINES.md), [motion](ANIMATION-STANDARDS.md) and [responsive](RESPONSIVE-STANDARDS.md) guides. Run npm run index after manifest changes, then npm run dev. Inspect Drafts, each direct preview route and Explorer. Never hand-edit registry files. Stop the dev server before the [release checks](QUALITY-CHECKLIST.md).
