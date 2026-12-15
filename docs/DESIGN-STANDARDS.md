# Art direction and design tokens

Make the primary decision clear before adding decoration. An estate buyer needs location, price and a path to a viewing. A print buyer needs to inspect the work and find the studio. Give those decisions different visual weight.

## What DESIGN.md should explain

| Topic | Evidence another developer can use |
| --- | --- |
| Audience and intent | User task, tone, primary action and route sequence |
| Composition | Desktop columns, reading order, alignment, focal point and deliberate exceptions |
| Typography | Families, fallbacks, weights, line length, wrapping and fluid size range |
| Colour | Surface, ink, action, focus, contrast and states |
| Media | Subject, aspect ratio, focal point and mobile crop |
| Behaviour | Reflow, interaction triggers, timing and reduced-motion alternative |
| Adaptation | What preserves identity, what changes with client content and which demo details to replace |
| Origins | Research links, changes from references and license evidence |

Describe decisions at the level of a page. For example, keep the price beside the title on wide screens and directly below it on small screens so a visitor can compare listings before scrolling.

## Implement the system

Use prefixed Tailwind v4 utilities in new templates and local CSS Modules for bespoke styling. Scope resets to the template wrapper. Prefix font family aliases with the template ID. Use semantic HTML, informative headings, labels and visible focus. Aim for WCAG AA contrast of 4.5:1 for regular text, 3:1 for large text and 3:1 for meaningful control boundaries. Pair colour with text or shape for state.

Example tokens.json for a quiet property catalogue:

```json
{
  "colors": {"paper": "#F7F5EF", "ink": "#17332B"},
  "fonts": {"body": "Georgia, serif"},
  "typography": {"title": "clamp(2rem, 5vw, 5rem)"},
  "spacing": {"edge": "5vw"},
  "grid": {"gap": "24px"},
  "breakpoints": {"stack": "720px"},
  "motion": {"short": "180ms"},
  "radius": {"photo": "2px"}
}
```

The renderer exposes --colors-paper, --typography-title and the other group-key pairs on the preview wrapper. Reference them with var() in CSS. Use six-digit hex colours. Use literal media query thresholds matching the recorded breakpoints. CSS custom properties cannot supply media query conditions. Keep complex expressions outside the token file if the schema rejects them.

## Homepage depth for agency sites

Plan a complete homepage journey. Give visitors enough detail to evaluate the work, understand the services and process, resolve common questions and take a useful next step. [Folio](../templates/agency/folio/pages/Home.tsx) illustrates this depth with eight sections. Vary the sequence and format for each brief. Review the full scroll on desktop and mobile for missing decisions, repetitive layouts and filler.
