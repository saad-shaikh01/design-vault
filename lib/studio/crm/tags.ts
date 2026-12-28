import { z } from "zod";
import { db } from "../store";
import { tagName } from "../api/bulk";

/** Tag colours are a fixed palette (never free CSS), so a stored value cannot inject styles. */
export const tagColours = ["slate", "red", "orange", "amber", "green", "teal", "blue", "violet", "pink"] as const;
export type TagColour = (typeof tagColours)[number];
export type TagRow = { name: string; colour: TagColour; count: number };

const key = (n: string) => n.trim().toLowerCase();

/** Every tag in use or defined, with its colour and how many leads carry it. */
export function listTags(): TagRow[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const r of db().prepare("SELECT tags FROM leads_index WHERE tags != ''").all() as { tags: string }[])
    for (const t of r.tags.split(",")) {
      if (!t) continue;
      const e = counts.get(key(t)) ?? { name: t, n: 0 };
      e.n++;
      counts.set(key(t), e);
    }
  const defs = new Map(
    (db().prepare("SELECT key,name,colour FROM tag_defs").all() as { key: string; name: string; colour: TagColour }[]).map((r) => [
      r.key,
      r,
    ]),
  );
  const out: TagRow[] = [];
  for (const [k, e] of counts) out.push({ name: defs.get(k)?.name ?? e.name, colour: defs.get(k)?.colour ?? "slate", count: e.n });
  for (const [k, d] of defs) if (!counts.has(k)) out.push({ name: d.name, colour: d.colour, count: 0 });
  return out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function setTagColour(name: unknown, colour: unknown, now = new Date()) {
  const n = tagName.parse(name);
  const c = z.enum(tagColours).parse(colour);
  db()
    .prepare("INSERT INTO tag_defs(key,name,colour,created_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET colour=excluded.colour,name=excluded.name")
    .run(key(n), n, c, now.toISOString());
}

/** Removes the colour definition of an unused tag (a tag that leads still carry stays visible in grey). */
export function forgetTag(name: unknown) {
  const n = tagName.parse(name);
  db().prepare("DELETE FROM tag_defs WHERE key=?").run(key(n));
}
