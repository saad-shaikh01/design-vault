# Template release checklist

Use this as a review record. Keep the template in draft until its owner approves publication. Record the ID, version, tested commit, reviewer, date and any outstanding issues.

## Automated checks

Run from the root on Node 24 after installing dependencies. Install Playwright Chromium once with npx playwright install chromium or set CHROMIUM_PATH to a local executable.

```sh
npm run validate
npm run index
npm run lint
npm run typecheck
npm test
npm run build
npm run e2e
npm start
```

In another terminal, replace AGE-001 with the draft ID. Use a fresh output path if the defaults already exist. Use --force on capture after shared renderer changes.

```sh
npm run capture -- --id AGE-001 --port 3000
npm run index
npm run pack:ai -- --id AGE-001
npm run export -- --id AGE-001
```

- [ ] Record results for validation, lint, types, tests and build. The current smoke suite covers the library and pilot. Review the new template separately.
- [ ] Confirm captures exist for every page and declared section at all three widths. Check captures.json against actual files. Investigate image failures, overflow, runtime errors and serious or critical axe violations.
- [ ] Review every changed WebP before committing. Capture writes to public/previews/ID and can replace previous files. Keep the prior approved revision in Git.

## Manual acceptance

- [ ] Compare the opening, middle and footer against the design brief and closest existing reference. Record how they differ.
- [ ] Open every nested URL directly, refresh and navigate back. Check all CTAs, error and empty states. Clearly identify demo-only behaviour. Verify Explorer anchors and copied references.
- [ ] Complete the [responsive](RESPONSIVE-STANDARDS.md) and [motion](ANIMATION-STANDARDS.md) reviews. Inspect keyboard order, focus, labels, contrast and alternative text.
- [ ] Check [asset rights](ASSET-GUIDELINES.md), dependencies, design notes and all replacement instructions. Remove unused files and private information.
- [ ] Extract the context ZIP. Check START-HERE.md, inventory.json, source, asset records and screenshots. Verify a reader can identify the defining rules without repository access.
- [ ] Export to a fresh directory outside the checkout using --out. Run npm install, npm run build and npm start -- -p 3100 there. Compare matching routes at all three widths against the library. Check for broken assets, library imports and preview links.

## Decision

Record pass, fail or untested for each area with evidence and a reason for skipped checks. Keep unresolved defects visible. After owner approval, change status to published, validate, reindex and rebuild. Recreate captures and packs from the final version because changing the manifest changes its content hash. Verify the published gallery card and direct routes before sharing.
