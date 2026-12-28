import { closeDb } from "../../lib/studio/store";
import { runDue } from "../../lib/studio/sourcing/searches";

/**
 * Scheduled discovery (P10). `npm run studio:sourcing` checks every hour for saved searches that are due;
 * `-- --once` checks once and exits (for cron). Results go to the review queue, never straight to leads.
 * STUDIO_SOURCING_PROVIDER=mock runs against fixtures: no network, no key.
 */
const once = process.argv.includes("--once");
async function pass() {
  const done = await runDue();
  for (const d of done) console.log(new Date().toISOString(), d.id, d.result.status, `${d.result.added} new of ${d.result.found}`, d.result.detail);
  if (!done.length) console.log(new Date().toISOString(), "no saved search is due");
}
await pass();
if (once) closeDb();
else setInterval(() => void pass().catch((e) => console.error(e)), 3600_000);
