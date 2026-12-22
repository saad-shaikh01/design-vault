import { z } from "zod";
import { get, save, transaction } from "../store";
import { log, stages, type Lead } from "../model";
import { matchingIds, parseQuery } from "./leads-list";

export const tagName = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[\p{L}\p{N} ._&-]+$/u, "Use letters, numbers, spaces, . _ & -");
const ids = z.array(z.uuid()).max(2000);
const target = z.object({
  ids: ids.optional(),
  /** URL search string of the list view; resolves to every matching lead (max 10,000). */
  query: z.string().max(1000).optional(),
});
export const bulkInput = z.discriminatedUnion("action", [
  target.extend({ action: z.literal("stage"), stage: z.enum(stages) }),
  target.extend({ action: z.literal("tag"), tag: tagName }),
  target.extend({ action: z.literal("suppress") }),
  target.extend({
    action: z.literal("follow"),
    date: z.union([z.iso.date(), z.literal("")]),
  }),
]);
export const moveInput = z.object({
  moves: z.array(z.object({ id: z.uuid(), stage: z.enum(stages) })).max(2000),
});
export type BulkResult = {
  changed: number;
  skipped: number;
  /** previous stage of each changed lead, so a stage change can be undone */
  previous: { id: string; stage: string }[];
};

export function resolveIds(t: z.infer<typeof target>) {
  if (t.ids?.length) return [...new Set(t.ids)];
  if (t.query !== undefined)
    return matchingIds(parseQuery(new URLSearchParams(t.query)), 10000);
  throw Error("Choose leads first");
}

/** Closes the pitch link and stops outreach (same effect as the per-lead "Do not contact"). */
export function suppress(l: Lead) {
  if (l.blocked) return false;
  l.blocked = true;
  l.follow = "";
  delete l.share;
  log(l, "Do not contact");
  return true;
}
export function moveStage(l: Lead, stage: Lead["stage"]) {
  if (l.stage === stage) return false;
  const from = l.stage;
  l.stage = stage;
  if (l.blocked) l.follow = "";
  log(l, `Stage ${from} → ${stage}`);
  return true;
}
export function addTag(l: Lead, tag: string) {
  const tags = l.tags ?? [];
  if (tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return false;
  l.tags = [...tags, tag];
  log(l, "Tag added · " + tag);
  return true;
}

function each(
  idList: string[],
  fn: (l: Lead) => boolean,
  prev?: (l: Lead) => string,
): BulkResult {
  const out: BulkResult = { changed: 0, skipped: 0, previous: [] };
  transaction(() => {
    for (const id of idList) {
      let l: Lead;
      try {
        l = get(id);
      } catch {
        out.skipped++;
        continue;
      }
      const before = prev?.(l);
      if (fn(l)) {
        save(l);
        out.changed++;
        if (before !== undefined) out.previous.push({ id, stage: before });
      } else out.skipped++;
    }
  });
  return out;
}

export function bulk(input: unknown): BulkResult {
  const b = bulkInput.parse(input);
  const list = resolveIds(b);
  if (b.action === "stage")
    return each(
      list,
      (l) => moveStage(l, b.stage),
      (l) => l.stage,
    );
  if (b.action === "tag") return each(list, (l) => addTag(l, b.tag));
  if (b.action === "follow")
    return each(list, (l) => {
      if (l.blocked || l.follow === b.date) return false;
      l.follow = b.date;
      log(l, b.date ? "Follow up " + b.date : "Follow-up cleared");
      return true;
    });
  return each(list, suppress);
}

/** Individual moves (board drag, undo): each lead goes to its own stage. */
export function move(input: unknown): BulkResult {
  const { moves } = moveInput.parse(input);
  const out: BulkResult = { changed: 0, skipped: 0, previous: [] };
  transaction(() => {
    for (const m of moves) {
      const r = each([m.id], (l) => moveStage(l, m.stage), (l) => l.stage);
      out.changed += r.changed;
      out.skipped += r.skipped;
      out.previous.push(...r.previous);
    }
  });
  return out;
}
