/**
 * Studio sequence worker: `npm run studio:worker` (loop every 60 s) or `npm run studio:worker -- --once`.
 * Reads the same database as the app (STUDIO_DIR). It only works on sequences the owner approved, sends
 * nothing while "Automatic sending" is paused in Studio, and goes through the same guards as the Send
 * button. Email stays in mock mode (nothing delivered) until real sending is switched on in Settings.
 * Set STUDIO_ORIGIN to the public address of Studio so pitch and unsubscribe links are correct.
 */
import { closeDb } from "../../lib/studio/store";
import { getSettings, realEmail } from "../../lib/studio/messaging/settings";
import { tick } from "../../lib/studio/sequences/worker";
import { pollInbox } from "../../lib/studio/inbox/imap";
import { processDeliveries } from "../../lib/studio/platform/webhooks";
import { offsiteDue, runOffsite } from "../../lib/studio/platform/offsite";
import { redact } from "../../lib/studio/security/redact";
import { notifyTick } from "../../lib/studio/notify/events";

const once = process.argv.includes("--once");
const every = Math.max(10, Number(process.env.STUDIO_WORKER_INTERVAL) || 60) * 1000;
const origin = process.env.STUDIO_ORIGIN?.replace(/\/$/, "");

if (!origin && realEmail(getSettings())) {
  console.error("Real email sending is on, so STUDIO_ORIGIN (the public https address of Studio) must be set for the worker.");
  process.exit(1);
}
let stop = false;
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    stop = true;
  });

console.log(
  `Studio worker started (${once ? "once" : `every ${every / 1000}s`}). Email: ${realEmail(getSettings()) ? "LIVE provider" : "mock, nothing is delivered"}.`,
);
while (!stop) {
  try {
    const r = await tick({ origin });
    const note = r.skipped ? `skipped (${r.skipped})` : `scheduled ${r.scheduled}, tasks ${r.tasks}, sent ${r.sent}, held ${r.held}, stopped ${r.stopped}, completed ${r.completed}`;
    console.log(new Date().toISOString(), note);
    // optional read-only mailbox check (off unless switched on in the Inbox); one failure never stops the loop
    const box = await pollInbox();
    if (!box.skipped) console.log(new Date().toISOString(), `inbox: ${box.fetched} read, ${box.stored} replies, ${box.bounces} bounces, ${box.errors} errors`);
    // outgoing webhooks (signed, retried) and the scheduled off-site backup with its restore test
    const hooks = await processDeliveries();
    if (hooks.sent || hooks.failed || hooks.retried) console.log(new Date().toISOString(), `webhooks: ${hooks.sent} sent, ${hooks.retried} to retry, ${hooks.failed} failed`);
    if (offsiteDue()) {
      const run = await runOffsite();
      console.log(new Date().toISOString(), `off-site backup: ${run.ok ? "ok" : "FAILED"} ${run.detail}`);
    }
    // owner alerts and the daily digest; a failure here is swallowed and never stops sending
    const n = await notifyTick();
    if (n.followUps || n.digest || n.sent) console.log(new Date().toISOString(), `alerts: ${n.followUps} follow-ups, digest ${n.digest ? "sent" : "no"}, ${n.sent} delivered`);
  } catch (e) {
    console.error(new Date().toISOString(), "tick failed:", redact(e));
  }
  if (once) break;
  await new Promise((r) => setTimeout(r, every));
}
closeDb();
