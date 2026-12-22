# Session playbook

Keeps sessions short and cheap without weakening any check. It adds no requirements to AGENTS.md and never overrides it: read AGENTS.md, HANDOFF.md and the relevant guide first, as always. Preserve template IDs, draft status, portable paths and independent exports.

## One job per session

Pick one job: research and plan, implement one page group, run the gate, fix gate failures, export, or update docs. Finish it, write the resume note and stop. Do not mix tooling work with template work. Tooling jobs never create or restyle a template.

## Read at the start

- The template's HANDOFF.md entry (the `handoff-<ID>` region, plus any hand-written paragraph for it).
- The template's `DESIGN.md` and `tokens.json`.
- The latest `.vault-reports/<ID>/gate-report.json`, or its 30-line summary from `npm run gate`.
- The template's resume note (below), if present.

## Do not read

- Other templates' source, captures or archives, unless the plan compares with them (then read only the file in question).
- Whole logs. Summarize them or read the first failing items.
- Screenshots unless the job is visual review; reference them by path.
- Unrelated phases of docs/studio-v3.

## When to start a new session

After about 40 tool calls, or whenever the job changes (for example from implementation to gate fixing). Before ending, run the gate, run the handoff generator and write the resume note. Do not carry a long context across jobs; the files above carry the state.

## Handoff entry

After the gate has run:

    npm run handoff -- --id X --tests "44 passed, 0 failed"

It writes status, widths checked, passed steps, test counts and unverified items from the gate report into the region `<!-- vault:auto:begin handoff-X -->` of HANDOFF.md. Re-running replaces only that region. Everything outside the markers, including hand-written history, is never touched or deleted. Use `--note "text"` (repeatable) for extra bullets and `--dry-run` to preview. It exits with an error and changes nothing if the gate report is missing or malformed. It records only what the gate recorded: manual checks (live motion at normal and reduced motion, 1920 and 2560 px composition, captures, exports) must be added with `--note` once actually done, and are otherwise listed as unverified. The generator does not replace the HANDOFF.md update that AGENTS.md requires; it drafts the factual part.

## Resume note

At the end of each session write one paragraph in the template's `DESIGN.md`, under a heading `## Resume`: what is done, what is next, what was deliberately not done, open questions, the exact command to continue. Replace the previous paragraph rather than stacking them. Keep it factual.

## Model guidance (recommendation, not enforced)

- Smaller model: bulk edits, running tests and gates, exports, extraction scripts, docs regeneration, handoff.
- Larger model: layout, art direction, motion design, and reviewing wide-screen composition.
Switching model means a new session, per the rule above.
