import { provider, available, pitchCopy } from "../../../lib/studio/ai";
import { usage } from "../../../lib/studio/usage";
import { apifyConfig, dataset, task } from "../../../lib/studio/apify";
import { codexPack } from "../../../lib/studio/codex";
import { z } from "zod";
import { operator } from "../../../lib/studio/auth";
import {
  all,
  get,
  save,
  add,
  remove,
  asset,
  readAsset,
} from "../../../lib/studio/store";
import {
  copy,
  duplicate,
  link,
  log,
  offer,
  profile,
  stages,
  today,
} from "../../../lib/studio/model";
import { limited, localPost, response, token } from "../../../lib/studio/http";
import { audit, image } from "../../../lib/studio/audit";
import { csv, discover } from "../../../lib/studio/discovery";
import { generate, ranked, references } from "../../../lib/studio/generate";
import { portable, walkthrough } from "../../../lib/studio/production";
import { site, pages } from "../../../lib/studio/site";
import { channels } from "../../../lib/studio/outreach";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (e: unknown) => {
  const error =
    e instanceof z.ZodError
      ? e.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
      : e instanceof Error &&
          !/SQLITE|ENOENT|ffmpeg|fetch failed|JSON|spawn|executable|launch|database|unknown error/i.test(
            e.message,
          )
        ? e.message.slice(0, 240)
        : "Operation unavailable. Check server configuration and dependencies.";
  return json({ error }, 400);
};
function state(
  message = "",
  id = "",
  results?: unknown,
  source = "Google Maps",
) {
  return json({
    leads: all(),
    references,
    providers: {
      places: !!process.env.GOOGLE_PLACES_KEY,
      engines: available(),
      apify: apifyConfig(),
    },
    sender: process.env.STUDIO_SENDER || "Saad",
    message,
    id,
    results,
    source,
    usage: usage(),
  });
}
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  const q = new URL(r.url).searchParams,
    id = q.get("id");
  if (!id) return state();
  try {
    const l = get(id),
      file = q.get("asset"),
      page = q.get("page");
    if (file)
      return response(new Uint8Array(readAsset(file, l.id)), "image/webp");
    if (page && pages.includes(page) && l.demo)
      return response(
        site(
          l.profile,
          l.demo,
          page,
          (k) => "/api/studio?id=" + id + "&page=" + k,
          l.demo.art ? "/api/studio?id=" + id + "&asset=" + l.demo.art : "",
        ),
      );
    if (q.has("zip") || q.has("codex")) {
      const pack = q.has("codex");
      const res = response(
        new Uint8Array(pack ? codexPack(l) : portable(l)),
        "application/zip",
      );
      res.headers.set(
        "Content-Disposition",
        pack
          ? 'attachment; filename="codex-brief.zip"'
          : 'attachment; filename="website.zip"',
      );
      return res;
    }
    return json(ranked(l.profile));
  } catch (e) {
    return fail(e);
  }
}
const text = z.string().trim().min(1).max(3000);
const options = z.object({
  reference: z.string().default(""),
  style: z.enum(["Auto", "Editorial", "Minimal", "Bold"]).default("Auto"),
  engine: provider.optional(),
  ai: z.boolean().default(false),
});
export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const input = await limited(r, 6_000_000);
    const form = r.headers.get("content-type")?.startsWith("multipart")
      ? await input.formData()
      : null;
    const b: Record<string, unknown> = form
      ? Object.fromEntries(form)
      : await input.json();
    const op = text.parse(b.op);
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
      const ids = add(z.array(profile).min(1).max(100).parse(b.rows));
      return state(ids.length + " added. Existing matches skipped.");
    }
    if (op === "discover")
      return state("Review matches before adding them.", "", await discover(b));
    if (op === "import" || op === "create") {
      const profiles =
        op === "import" ? csv(z.string().parse(b.csv)) : [profile.parse(b)];
      const ids = add(profiles);
      return state(
        `${ids.length} added · ${profiles.length - ids.length} duplicates skipped`,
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
    const l = get(z.uuid().parse(b.id));
    if (l.version !== Number(b.version))
      throw Error("Record changed. Refresh before editing.");
    if (op === "rewrite") {
      const engine = provider.parse(b.engine);
      if (
        engine === "local" ||
        l.blocked ||
        !l.share ||
        l.share.expires <= Date.now()
      )
        throw Error("Select an active pitch and a model");
      const channel = z.enum(channels).parse(b.channel);
      return json({
        ...(await pitchCopy(engine, l.share, channel)),
        usage: usage(),
      });
    }
    if (op === "delete") {
      remove(l);
      return state("Deleted");
    }
    if (op === "profile") {
      const p = profile.parse(b);
      if (
        all().some((other) => other.id !== l.id && duplicate(other.profile, p))
      )
        throw Error("A matching lead already exists");
      if (l.profile.website !== p.website) delete l.audit;
      l.profile = p;
      log(l, "Profile updated");
    } else if (op === "stage") {
      l.stage = z.enum(stages).parse(b.stage);
      l.follow = z.union([z.iso.date(), z.literal("")]).parse(b.follow);
      if (l.blocked) l.follow = "";
      log(l, l.stage + (l.follow ? " · Follow up " + l.follow : ""));
    } else if (op === "note") log(l, text.parse(b.note));
    else if (op === "block" || op === "revoke") {
      if (op === "block") {
        l.blocked = true;
        l.follow = "";
      }
      delete l.share;
      log(l, op === "block" ? "Do not contact" : "Link revoked");
    } else if (op === "audit") {
      const local = b.engine === "lighthouse";
      l.audit = await audit(l.id, l.profile.website, local);
      log(
        l,
        local ? "Local Lighthouse audit recorded" : "PageSpeed audit recorded",
      );
    } else if (op === "findings") {
      l.audit ??= {
        url: l.profile.website,
        date: today(),
        images: {},
        findings: [],
        metrics: [],
      };
      l.audit.findings = z
        .string()
        .max(2600)
        .parse(b.findings)
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean);
      log(l, "Audit findings reviewed");
    } else if (op === "upload") {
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
        l.audit ??= {
          url: l.profile.website,
          date: today(),
          images: {},
          findings: [],
          metrics: [],
        };
        l.audit.images[kind] = key;
      }
      log(l, "Uploaded " + kind + " image");
    } else if (op === "generate") {
      if (l.blocked) throw Error("Contact excluded");
      const o = options.parse(b);
      await generate(
        l,
        o.reference,
        o.style,
        o.engine ?? (o.ai ? "openai" : "local"),
      );
    } else if (op === "edit" && l.demo) {
      Object.assign(l.demo, copy.parse(b), {
        accent: z
          .string()
          .regex(/^#[a-f0-9]{6}$/i)
          .parse(b.accent),
      });
      log(l, "Updated design copy");
    } else if (op === "publish") {
      if (!l.demo || l.blocked)
        throw Error("An active prospect and a draft are required");
      const days = z.coerce.number().int().min(1).max(90).parse(b.days),
        proposal = offer.parse(b);
      const old = l.share;
      const keep =
        old &&
        old.accepted &&
        old.offer.price === proposal.price &&
        old.offer.scope === proposal.scope &&
        old.offer.timeline === proposal.timeline;
      l.share = {
        demo: l.demo,
        profile: l.profile,
        offer: proposal,
        audit: l.audit,
        token: token(),
        expires: Date.now() + days * 86400000,
        tracking: b.tracking === true,
        accepted: keep ? old.accepted : undefined,
      };
      if (!keep) l.paid = false;
      log(l, "Published new private link · USD " + proposal.price);
    } else if (op === "sent") {
      if (l.blocked || !l.share || l.share.expires <= Date.now())
        throw Error("No active pitch");
      const channel = z.enum(channels).parse(b.channel);
      l.channel = channel;
      l.sent++;
      if (["New", "Qualified", "Demo ready"].includes(l.stage))
        l.stage = "Contacted";
      l.follow = z.union([z.iso.date(), z.literal("")]).parse(b.follow);
      log(l, channel + " sent · " + text.parse(b.body));
    } else if (op === "billing" && l.share?.accepted) {
      l.paid = z.boolean().parse(b.paid);
      l.share.offer.delivery = link.parse(b.delivery);
      log(
        l,
        "Payment " + (l.paid ? "recorded" : "pending") + " · handover updated",
      );
    } else if (op === "video") {
      const video = await walkthrough(l);
      return response(video, "video/mp4");
    } else throw Error("Action unavailable");
    save(l);
    return state("Saved", l.id);
  } catch (e) {
    return fail(e);
  }
}
