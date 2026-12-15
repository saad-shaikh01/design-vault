# Template contract v1

This contract is proposed for implementation in milestone 1. The sample describes file relationships only.

## Ownership

- `app/(library)/` owns the dashboard. `app/preview/[id]/[[...slug]]/` owns the preview document. Keep the root layout free of dashboard fonts and styles.
- `templates/<industry>/<slug>/` owns template.json, tokens.json, DESIGN.md, assets.json, pages/, layouts/, sections/, components/, animations/, styles/ and data/.
- `public/templates/<ID>/` holds local fonts, images, icons and videos. Use stable IDs in asset URLs so moving a template between industries preserves links.
- `public/previews/<ID>/` holds approved WebP captures. Keep temporary captures outside public/.
- `registry/` is generated. Never manually edit an index. Shared code is limited to contracts, navigation, asset resolution and tooling. No template imports another template or dashboard UI.

## Manifest example

```json
{
  "schemaVersion": 1,
  "id": "REA-001",
  "version": "1.0.0",
  "status": "draft",
  "name": "Example Estate",
  "industry": "real-estate",
  "niche": "residential",
  "styles": ["editorial", "photography-led"],
  "theme": "light",
  "layout": "asymmetric",
  "layoutFile": "layouts/Main.tsx",
  "pages": [
    {"path": "/", "file": "pages/Home.tsx", "sections": ["hero"]},
    {"path": "/about", "file": "pages/About.tsx", "sections": ["story"]}
  ],
  "sections": [
    {"key": "hero", "type": "hero", "file": "sections/Hero.tsx"},
    {"key": "story", "type": "about", "file": "sections/Story.tsx"}
  ],
  "dependencies": [],
  "sourceLicense": "owned"
}
```

- Validate with strict Zod schemas. ID matches ^[A-Z]{3}-[0-9]{3,}$ and is permanent. Allocate the next available number within a documented prefix. Never recycle IDs. Use lowercase kebab-case folder names and route segments. Require one home route. Use concrete paths for demo detail pages.
- Reject duplicate IDs, case collisions, missing exports, unknown section keys, unresolved assets and paths escaping the template root, including symlinks. Resolve section references as ID/key. Preserve page order and section order.
- Each page default-exports a React component. The template layout accepts children. Shared helpers resolve internal routes and asset paths for both preview and standalone output. Only trusted local code may run.
- tokens.json owns named colors, typography, spacing, grid, breakpoints and motion. Generate scoped CSS variables from it. Keep exceptional art direction in local CSS Modules. Each font family gets an ID prefix.
- DESIGN.md records visual hierarchy, spacing relationships, navigation states, crops, mobile rearrangement, motion, reduced-motion fallback, distinctive choices and what may change. Include page-specific exceptions.
- assets.json records relative path, origin, author, license evidence, attribution, redistribution and client-use permissions per file. Exclude unknown or restricted material from exports and report required replacements. Check source licensing too.
- Drafts can preview directly. Only published entries appear in default search. Retired IDs remain reserved. Published entries require complete documentation, reviewed screenshots and a passing build.
