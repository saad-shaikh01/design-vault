import { z } from "zod";
import { provider } from "../ai";
import { dataset, task } from "../apify";
import { add, asset, remove, save, get, all } from "../store";
import {
  copy,
  duplicate,
  log,
  profile,
  stages,
  today,
  type Lead,
} from "../model";
import { response } from "../http";
import { audit, image } from "../audit";
import { csv, discover } from "../discovery";
import { generate } from "../generate";
import { walkthrough } from "../production";
import { state, text } from "./common";
import { screenProfiles } from "../compliance/tombstone";
import { purgeLeadPitch } from "../pitch/purge";

const options = z.object({
  reference: z.string().default(""),
  style: z.enum(["Auto", "Editorial", "Minimal", "Bold"]).default("Auto"),
  engine: provider.optional(),
  ai: z.boolean().default(false),
});

/** Operations that do not target one existing lead (intake and batches). */
export async function intakeOp(
  op: string,
  b: Record<string, unknown>,
): Promise<Response | undefined> {
  if (op === "apifyRead") {
    const page = await dataset(b);
    return state(
      page.results.length +
        " valid businesses in " +
        page.total +
        " rows. Review before saving.",
      "",
      page.results,
      "Apify",
    );
  }
  if (op === "apifyRun" || op === "apifyStatus") {
    if (op === "apifyRun" && b.confirmed !== true)
      throw Error("Confirm the configured task and its potential costs");
    const run = await task(op === "apifyRun");
    return state("Apify · " + run.status);
  }
  if (op === "apifyImport") {
    const rows = z.array(profile).min(1).max(100).parse(b.rows);
    const held = screenProfiles(rows).length;
    const ids = add(rows);
    return state(ids.length + " added. Existing matches skipped" + (held ? ` · ${held} skipped (erased or do-not-contact)` : "") + ".");
  }
  if (op === "discover") {
    const found = await discover(b);
    // erased people and do-not-contact entries are not offered again
    const held = new Set(screenProfiles(found).map((x) => x.index));
    return state(
      "Review matches before adding them." + (held.size ? ` ${held.size} hidden (erased or do-not-contact).` : ""),
      "",
      found.filter((_, i) => !held.has(i)),
    );
  }
  if (op === "import" || op === "create") {
    const profiles =
      op === "import" ? csv(z.string().parse(b.csv)) : [profile.parse(b)];
    const held = screenProfiles(profiles).length;
    const ids = add(profiles);
    return state(
      `${ids.length} added · ${profiles.length - ids.length - held} duplicates skipped` + (held ? ` · ${held} skipped (erased or do-not-contact)` : ""),
      ids[0],
    );
  }
  if (op === "batch") {
    const ids = z.array(z.uuid()).min(1).max(25).parse(b.ids);
    let done = 0;
    for (const id of new Set(ids)) {
      const l = get(id);
      if (l.blocked || l.demo) continue;
      await generate(l);
      save(l);
      done++;
    }
    return state(
      done + " local drafts created. Existing drafts and opt-outs skipped.",
    );
  }
  return undefined;
}

/**
 * Profile, audit, assets and design operations on one lead.
 * Returns true when the lead changed and must be saved, a Response to answer
 * directly, or false when the op belongs to another domain.
 */
export async function leadOp(
  op: string,
  l: Lead,
  b: Record<string, unknown>,
): Promise<boolean | Response> {
  if (op === "delete") {
    await purgeLeadPitch(l.id);
    remove(l);
    return state("Deleted");
  }
  if (op === "profile") {
    const p = profile.parse(b);
    if (all().some((other) => other.id !== l.id && duplicate(other.profile, p)))
      throw Error("A matching lead already exists");
    if (l.profile.website !== p.website) delete l.audit;
    l.profile = p;
    log(l, "Profile updated");
    return true;
  }
  if (op === "stage") {
    l.stage = z.enum(stages).parse(b.stage);
    l.follow = z.union([z.iso.date(), z.literal("")]).parse(b.follow);
    if (l.blocked) l.follow = "";
    log(l, l.stage + (l.follow ? " · Follow up " + l.follow : ""));
    return true;
  }
  if (op === "note") {
    log(l, text.parse(b.note));
    return true;
  }
  if (op === "audit") {
    const local = b.engine === "lighthouse";
    l.audit = await audit(l.id, l.profile.website, local);
    log(
      l,
      local ? "Local Lighthouse audit recorded" : "PageSpeed audit recorded",
    );
    return true;
  }
  if (op === "findings") {
    l.audit ??= emptyAudit(l);
    l.audit.findings = z
      .string()
      .max(2600)
      .parse(b.findings)
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
    log(l, "Audit findings reviewed");
    return true;
  }
  if (op === "upload") {
    if (!(b.file instanceof File)) throw Error("Choose an image");
    const kind = z.enum(["art", "mobile", "desktop"]).parse(b.kind);
    const key = asset(
      l.id,
      await image(new Uint8Array(await b.file.arrayBuffer())),
    );
    if (kind === "art") {
      l.art = key;
      if (l.demo) l.demo.art = key;
    } else {
      l.audit ??= emptyAudit(l);
      l.audit.images[kind] = key;
    }
    log(l, "Uploaded " + kind + " image");
    return true;
  }
  if (op === "generate") {
    if (l.blocked) throw Error("Contact excluded");
    const o = options.parse(b);
    await generate(
      l,
      o.reference,
      o.style,
      o.engine ?? (o.ai ? "openai" : "local"),
    );
    return true;
  }
  if (op === "edit" && l.demo) {
    Object.assign(l.demo, copy.parse(b), {
      accent: z
        .string()
        .regex(/^#[a-f0-9]{6}$/i)
        .parse(b.accent),
    });
    log(l, "Updated design copy");
    return true;
  }
  if (op === "video") return response(await walkthrough(l), "video/mp4");
  return false;
}

const emptyAudit = (l: Lead) => ({
  url: l.profile.website,
  date: today(),
  images: {},
  findings: [],
  metrics: [],
});
