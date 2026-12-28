import { db } from "../store";
import { list, revokeLeadDemos } from "./demo";
import { host } from "./hosting";
import { removeLeadMedia } from "./media";

/** Deletes everything P11 keeps for a lead: hosted demos, walkthrough video, options, events and alerts. */
export async function purgeLeadPitch(leadId: string) {
  await revokeLeadDemos(leadId);
  for (const d of list(leadId)) await host().unpublish(d.ref).catch(() => undefined);
  removeLeadMedia(leadId);
  const d = db();
  for (const t of ["pitch_events", "pitch_options", "pitch_alerts", "demo_deploys"])
    d.prepare(`DELETE FROM ${t} WHERE lead_id=?`).run(leadId);
}
