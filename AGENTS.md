# DesignVault project instructions

Read HANDOFF.md and the relevant contract or guide before editing. Preserve template IDs, draft status, portable paths and independent exports. Never create or redesign a site during tooling-only work.

## Before creating a template

Production modes (Full, Full with `research: none`, Lite for client demos only) are defined in docs/PRODUCTION-MODES.md. New vault templates always use Full mode.

- Identify the buyer, market, business model, customer objection and primary action. Research direct competitors for this particular business, including when the vault already covers its niche (skip this research only when the owner sets `research: none`). Aim for 5–10 relevant sites when available. Prioritize working sites over gallery images. Pinterest is optional.
- In DESIGN.md record URLs, what you actually observed, access limits and the decisions that follow. Distinguish observed behaviour from proposed interactions. Never infer licensing from a reference.
- Map each proposed page and section to a customer question, evidence or action. Remove redundant sections. Choose navigation, opening, content order, mobile behaviour and closing action from that journey. Treat page and section counts as guidance.
- Compare the plan with the closest vault entries, including same-niche work. Document structural differences in navigation, composition, internal pages and interaction. Rework a plan that only changes branding. Reuse technical conventions without copying the page sequence.

## Implementation and review

- Follow docs/TEMPLATE-CREATION.md for Tailwind v4 and local CSS Modules. Keep each template's art direction and tokens independent.
- Choose motion for a specific purpose using docs/ANIMATION-STANDARDS.md. Verify it live at normal motion and with reduced motion. Static captures alone cannot demonstrate transitions.
- Limit context to relevant files, summarize logs, reuse verified research where applicable and test changed paths first. Avoid regenerating unchanged assets. Run final checks per docs/QUALITY-CHECKLIST.md, including standalone and AI exports for new templates. Update HANDOFF.md after completion.

## Interaction and wide-screen review for every new website

- Style small controls as carefully as the hero. Inspect the open dropdown as well as the trigger. Match the template typography, surfaces, indicators, hover, selected and focus states. Avoid unstyled operating-system menus. Verify pointer, touch, keyboard, Escape, outside dismissal and accessible names.
- Give filtering, sorting and changing results immediate visual feedback with brief, interruptible motion. Preserve focus and adapt motion to the brand. Verify meaningful page and control transitions in a browser with normal and reduced motion.
- Separate full-bleed artwork from constrained text where the reference calls for it. Inspect the actual subject crop, seams, header overlap and edge coverage at 1920px and 2560px as well as smaller widths. Overflow checks alone cannot verify the composition.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
