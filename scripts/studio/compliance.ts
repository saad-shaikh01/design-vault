/**
 * Data-rights maintenance: `npm run studio:compliance -- retention [--confirm]` and `-- reapply [--confirm]`.
 * Both are dry runs unless --confirm is given. Nothing personal is printed: counts and short ids only.
 */
import { parseArgs } from "node:util";
import { retentionPlan, runRetention } from "../../lib/studio/compliance/retention";
import { reapplyErasures } from "../../lib/studio/compliance/reapply";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { confirm: { type: "boolean", default: false } } });
const cmd = positionals[0];
if (cmd === "retention") {
  const plan = retentionPlan();
  if (!plan.enabled) console.log("Retention is off. Set a number of days on the Compliance page.");
  else {
    console.log(`${plan.candidates.length} lost lead(s) older than ${plan.days} days with no open task (${plan.skippedOpenTasks} kept because of an open task).`);
    if (!values.confirm) console.log("Dry run: nothing deleted. Add --confirm to delete them.");
    else {
      const r = runRetention(plan.token);
      console.log(`Deleted ${r.erased}, failed ${r.failed.length}.`);
    }
  }
} else if (cmd === "reapply") {
  const r = reapplyErasures({ confirm: values.confirm });
  console.log(r.note || `${r.matches} lead(s) match the erasure ledger (${r.ledger} entries).${r.dryRun ? " Dry run: nothing changed. Add --confirm." : ` Erased ${r.erased}.`}`);
} else {
  console.error("Usage: npm run studio:compliance -- retention|reapply [--confirm]");
  process.exit(2);
}
