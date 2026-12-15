# Asset preparation and rights

Use original work or files whose terms cover the intended use. Record the creator, original source and license evidence when acquiring a file. Keep restricted examples and private client materials outside the repository. A private dashboard still serves public files directly.

## Storage

Put files in public/templates/ID and list each in the template's assets.json. Use relative paths with simple letters, numbers, underscores and hyphens. Preserve case. Use the asset helper for URLs. Document inline SVG authorship in DESIGN.md. An all-inline original design may have an empty asset array.

Example record for an original photograph with cleared rights:

```json
[
  {
    "path": "images/courtyard.webp",
    "origin": "Original studio shoot",
    "author": "Cedar House Studio",
    "license": "Owned by studio, redistribution and client use permitted",
    "redistribute": true,
    "clientUse": true
  }
]
```

Replace the example with verified facts. Track any attribution text, proof location and exclusions in DESIGN.md without committing private contracts. Treat unknown rights as unapproved. Check font embedding, transfer, video, music and screenshot rights separately. A website-use license may exclude sending raw files in an AI pack. The current exporter requires owned source, both flags true and a nonempty license for each declared asset. Resolve restrictions by replacing files and regenerating screenshots.

## Delivery checks

- Use responsive AVIF or WebP photographs and SVG for suitable vector work. Reserve dimensions to avoid layout shifts. Load the main image promptly and defer below-fold media.
- Provide meaningful alt text for informative images. Hide decorative artwork from assistive technology. Caption meaningful audio and video.
- Use local licensed WOFF2 files when needed, with fallbacks. Check slow loading, mobile crops and missing requests.
- Inspect the archive before sharing. Remove secrets, personal data, unused source and unlicensed material from the template. The CLI cannot verify ownership or detect every secret.
