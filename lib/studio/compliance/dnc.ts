import { db, all } from "../store";
import { suppressedBy } from "../messaging/suppression";

/** Existing leads that match the do-not-contact list right now (preview; changes nothing). */
export function dncMatches(limit = 50) {
  const total = (db().prepare("SELECT COUNT(*) n FROM suppression").get() as { n: number }).n;
  const hits: { id: string; name: string; reason: string }[] = [];
  let count = 0;
  if (total)
    for (const l of all()) {
      const h = suppressedBy(l);
      if (!h) continue;
      count++;
      if (hits.length < limit) hits.push({ id: l.id, name: l.profile.name, reason: `${h.kind} is on the list` });
    }
  return { listed: total, matching: count, leads: hits };
}
