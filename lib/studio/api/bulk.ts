import { z } from "zod";
import { db, get, save, transaction } from "../store";
import { createDraft } from "../messaging/messages";
import { log, stages, type Lead } from "../model";
import { matchingIds, parseQuery } from "./leads-list";
import { suppressLead } from "../messaging/optout";
import { enroll } from "../sequences/enroll";
import { OPEN_STAGES, stopLeadSequences } from "../sequences/stop";
import { approve, schedule } from "../messaging/messages";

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
    action: z.literal("drafts"),
    channel: z.enum(["email", "whatsapp"]).default("email"),
    templateId: z.string().max(80).optional(),
  }),
  target.extend({ action: z.literal("sequence"), sequenceId: z.string().min(1).max(80) }),
  target.extend({ action: z.literal("schedule"), at: z.iso.datetime({ offset: true }) }),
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
  /** why leads were skipped, with counts (drafts action) */
  reasons?: Record<string, number>;
};

export function resolveIds(t: z.infer<typeof target>) {
  if (t.ids?.length) return [...new Set(t.ids)];
  if (t.query !== undefined)
    return matchingIds(parseQuery(new URLSearchParams(t.query)), 10000);
  throw Error("Choose leads first");
}

/** Closes the pitch link and stops outreach (same effect as the per-lead "Do not contact"). */
export function suppress(l: Lead) {
  return suppressLead(l, "Do not contact");
}
export function moveStage(l: Lead, stage: Lead["stage"]) {
  if (l.stage === stage) return false;
  const from = l.stage;
  l.stage = stage;
  if (!OPEN_STAGES.includes(stage)) stopLeadSequences(l.id, `stage changed to ${stage}`);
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

export function bulk(input: unknown, origin = ""): BulkResult {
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
  if (b.action === "drafts") return generateDrafts(list, b.channel, b.templateId, origin);
  if (b.action === "sequence") {
    const r = enroll(b.sequenceId, list);
    return { changed: r.changed, skipped: r.skipped, previous: [], reasons: r.reasons };
  }
  if (b.action === "schedule") return approveAndSchedule(list, b.at, origin);
  return each(list, suppress);
}

/** Creates one draft per lead from a template. Leads without a contact, a current pitch or that already have a draft queued are skipped with a reason. Nothing is approved or sent. */
function generateDrafts(
  idList: string[],
  channel: "email" | "whatsapp",
  templateId: string | undefined,
  origin: string,
): BulkResult {
  const out: BulkResult = { changed: 0, skipped: 0, previous: [], reasons: {} };
  const why = (r: string) => {
    out.skipped++;
    out.reasons![r] = (out.reasons![r] ?? 0) + 1;
  };
  const queued = db().prepare(
    "SELECT 1 FROM messages WHERE lead_id=? AND channel=? AND status IN ('draft','approved','scheduled')",
  );
  for (const id of idList) {
    try {
      if (queued.get(id, channel)) {
        why("already has a draft or approved message");
        continue;
      }
      createDraft({ leadId: id, channel, templateId: templateId || "default-" + channel + "-first" }, { origin });
      out.changed++;
    } catch (e) {
      why(
        e instanceof Error
          ? e.message.replace(/^.*?: (?=marked|on the|no )/, "")
          : "could not draft",
      );
    }
  }
  return out;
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

/**
 * Approves and schedules the existing drafts of the chosen leads for one time. Leads without a draft,
 * or whose draft can no longer be sent (suppressed, no address), are skipped with a reason. The worker
 * (or the owner pressing Send) delivers them; nothing is sent here.
 */
function approveAndSchedule(idList: string[], at: string, origin: string): BulkResult {
  const out: BulkResult = { changed: 0, skipped: 0, previous: [], reasons: {} };
  const why = (r: string) => {
    out.skipped++;
    out.reasons![r] = (out.reasons![r] ?? 0) + 1;
  };
  const find = db().prepare("SELECT id FROM messages WHERE lead_id=? AND status='draft' AND kind!='reply' ORDER BY created_at");
  for (const id of idList) {
    const drafts = (find.all(id) as { id: string }[]).map((m) => m.id);
    if (!drafts.length) {
      why("no draft to schedule");
      continue;
    }
    try {
      transaction(() => {
        approve(drafts, { origin });
        schedule(drafts, at, { origin });
      });
      out.changed += drafts.length;
    } catch (e) {
      why(e instanceof Error ? e.message.replace(/^.*?: (?=marked|on the|no )/, "") : "could not schedule");
    }
  }
  return out;
}
