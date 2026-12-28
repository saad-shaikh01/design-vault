import { dupKeys, type Profile } from "../model";
import { db } from "../store";

export type Match = { kind: "lead" | "candidate"; id: string; name: string; key: string };
const reason: Record<string, string> = {
  p: "same Google place",
  t: "same phone number",
  e: "same email",
  h: "same website",
  n: "same name and city",
};
export const describe = (m: Match) =>
  `${reason[m.key[0]] ?? "match"} as ${m.kind === "lead" ? "lead" : "a pending suggestion"} “${m.name}”`;

type Row = { id: string; name: string; city: string; phone: string; email: string; website: string; placeId: string };
const asProfile = (r: Row) =>
  ({ name: r.name ?? "", city: r.city ?? "", phone: r.phone ?? "", email: r.email ?? "", website: r.website ?? "", placeId: r.placeId ?? "" }) as Profile;

/**
 * Hash index of every existing lead and every pending or rejected suggestion (rejected ones stay so a weekly
 * search does not offer them again). Built once per import in O(n); each lookup is O(1).
 */
export class DupIndex {
  private map = new Map<string, Match>();
  static load(withCandidates = true) {
    const idx = new DupIndex();
    const d = db();
    for (const r of d
      .prepare(
        `SELECT id,json_extract(body,'$.profile.name') name,json_extract(body,'$.profile.city') city,json_extract(body,'$.profile.phone') phone,
 json_extract(body,'$.profile.email') email,json_extract(body,'$.profile.website') website,json_extract(body,'$.profile.placeId') placeId FROM leads`,
      )
      .all() as Row[])
      idx.put("lead", r.id, asProfile(r));
    if (withCandidates)
    for (const r of d
      .prepare(
        `SELECT id,json_extract(profile,'$.name') name,json_extract(profile,'$.city') city,json_extract(profile,'$.phone') phone,
 json_extract(profile,'$.email') email,json_extract(profile,'$.website') website,json_extract(profile,'$.placeId') placeId
 FROM sourcing_candidates WHERE status IN ('pending','rejected')`,
      )
      .all() as Row[])
      idx.put("candidate", r.id, asProfile(r));
    return idx;
  }
  put(kind: Match["kind"], id: string, p: Profile) {
    for (const key of dupKeys(p)) if (!this.map.has(key)) this.map.set(key, { kind, id, name: p.name, key });
  }
  find(p: Profile): Match | undefined {
    for (const key of dupKeys(p)) {
      const m = this.map.get(key);
      if (m) return m;
    }
  }
}
