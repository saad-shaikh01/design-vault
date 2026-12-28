import { randomUUID } from "node:crypto";
import { z } from "zod";
import { profile, type Profile } from "../model";
import { add, db, get, save, transaction } from "../store";
import { DupIndex, describe } from "./dedupe";
import { screenProfile } from "../compliance/tombstone";

export type Candidate = {
  id: string;
  batch: string;
  source: string;
  status: "pending" | "added" | "rejected";
  profile: Profile;
  note: string;
  searchId: string | null;
  leadId: string | null;
  createdAt: string;
};
type Row = { id: string; batch: string; source: string; status: Candidate["status"]; profile: string; note: string; search_id: string | null; lead_id: string | null; created_at: string };
const decode = (r: Row): Candidate => ({
  id: r.id,
  batch: r.batch,
  source: r.source,
  status: r.status,
  profile: r.profile ? profile.parse(JSON.parse(r.profile)) : (undefined as never),
  note: r.note,
  searchId: r.search_id,
  leadId: r.lead_id,
  createdAt: r.created_at,
});

export type Skipped = { index: number; name: string; reason: string };

/** Checks profiles against leads, suggestions and each other. Nothing is written. */
export function classify(profiles: Profile[], idx = DupIndex.load()) {
  const fresh: number[] = [];
  const skipped: Skipped[] = [];
  profiles.forEach((p, i) => {
    // erased people and the do-not-contact list are never suggested again (P17)
    const held = screenProfile(p);
    if (!held.ok) {
      skipped.push({ index: i, name: p.name, reason: "Not offered: " + (held.reason === "erased" ? "this person asked to be erased" : "on the do-not-contact list") });
      return;
    }
    const m = idx.find(p);
    if (m) skipped.push({ index: i, name: p.name, reason: "Duplicate: " + describe(m) });
    else {
      fresh.push(i);
      idx.put("candidate", "new-" + i, p);
    }
  });
  return { fresh, skipped };
}

/** Puts new, non-duplicate profiles into the review queue in one transaction. */
export function addCandidates(
  profiles: Profile[],
  meta: { source: string; batch?: string; searchId?: string; now?: Date },
) {
  const { fresh, skipped } = classify(profiles);
  const batch = meta.batch ?? randomUUID();
  const at = (meta.now ?? new Date()).toISOString();
  transaction(() => {
    const ins = db().prepare(
      "INSERT INTO sourcing_candidates(id,batch,source,status,profile,search_id,created_at) VALUES(?,?,?,'pending',?,?,?)",
    );
    for (const i of fresh) ins.run(randomUUID(), batch, meta.source, JSON.stringify(profiles[i]), meta.searchId ?? null, at);
  });
  return { batch, added: fresh.length, skipped };
}

export function listCandidates(q: { status?: string; page?: number; size?: number; q?: string }) {
  const status = ["pending", "added", "rejected"].includes(q.status ?? "") ? q.status! : "pending";
  const size = [25, 50, 100].includes(q.size ?? 0) ? q.size! : 25;
  const page = Math.max(1, Math.floor(q.page || 1));
  const like = q.q?.trim() ? "%" + q.q.trim().replace(/[\\%_]/g, "\\$&") + "%" : "";
  const where = "status=?" + (like ? " AND profile LIKE ? ESCAPE '\\'" : "");
  const args = like ? [status, like] : [status];
  const d = db();
  const total = (d.prepare(`SELECT COUNT(*) n FROM sourcing_candidates WHERE ${where}`).get(...args) as { n: number }).n;
  const rows = (
    d
      .prepare(`SELECT * FROM sourcing_candidates WHERE ${where} ORDER BY created_at DESC,id LIMIT ? OFFSET ?`)
      .all(...args, size, (page - 1) * size) as Row[]
  ).map(decode);
  const counts = Object.fromEntries(
    (d.prepare("SELECT status,COUNT(*) n FROM sourcing_candidates GROUP BY status").all() as { status: string; n: number }[]).map((r) => [r.status, r.n]),
  ) as Record<string, number>;
  return { rows, total, page, size, status, counts: { pending: counts.pending ?? 0, added: counts.added ?? 0, rejected: counts.rejected ?? 0 } };
}

const ids = z.array(z.uuid()).min(1).max(500);
export const idList = (v: unknown) => ids.parse(v);

/** Adds reviewed suggestions to the lead list. A suggestion that became a duplicate meanwhile is skipped and reported. */
export function approveCandidates(list: string[], now = new Date()) {
  return transaction(() => {
    const d = db();
    const rows = (d
      .prepare(`SELECT * FROM sourcing_candidates WHERE status='pending' AND id IN (${list.map(() => "?").join(",")})`)
      .all(...list) as Row[]).map(decode);
    // leads only: other pending suggestions are not duplicates of this one
    const idx = DupIndex.load(false);
    const out = { added: [] as string[], skipped: [] as Skipped[] };
    const upd = d.prepare("UPDATE sourcing_candidates SET status=?,lead_id=?,decided_at=?,note=? WHERE id=?");
    rows.forEach((c, i) => {
      const held = screenProfile(c.profile);
      if (!held.ok) {
        // queued before the erasure or the suppression: never becomes a lead
        const why = held.reason === "erased" ? "Erased person" : "On the do-not-contact list";
        upd.run("rejected", null, now.toISOString(), why, c.id);
        out.skipped.push({ index: i, name: c.profile.name, reason: why });
        return;
      }
      const m = idx.find(c.profile);
      if (m) {
        upd.run("rejected", null, now.toISOString(), "Duplicate: " + describe(m), c.id);
        out.skipped.push({ index: i, name: c.profile.name, reason: "Duplicate: " + describe(m) });
        return;
      }
      const [id] = add([c.profile], false);
      const l = get(id);
      l.events.unshift({ date: now.toISOString(), text: "Reviewed and approved from sourcing (" + (c.source || "import") + ")" });
      save(l);
      idx.put("lead", id, c.profile);
      upd.run("added", id, now.toISOString(), "", c.id);
      out.added.push(id);
    });
    return out;
  });
}

export function setCandidateStatus(list: string[], status: "rejected" | "pending", now = new Date()) {
  const from = status === "rejected" ? "pending" : "rejected";
  return transaction(
    () =>
      db()
        .prepare(
          `UPDATE sourcing_candidates SET status=?,decided_at=? WHERE status=? AND id IN (${list.map(() => "?").join(",")})`,
        )
        .run(status, status === "rejected" ? now.toISOString() : null, from, ...list).changes,
  );
}
