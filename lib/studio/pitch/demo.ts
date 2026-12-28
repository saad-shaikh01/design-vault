import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { unzipSync } from "fflate";
import { db, get } from "../store";
import { record } from "../api/workspace";
import type { Lead } from "../model";
import { activeShare } from "../messaging/vars";
import { findClaims, type Claim } from "./claims";
import { dirStats, host, inside } from "./hosting";

/**
 * Produces the finished static files of one client demo. The built-in generator renders the same concept
 * site as "Download website ZIP". The Track T3 command (`npm run demo`) plugs in through the same interface
 * when it exists in the checkout; it is never required.
 */
export interface DemoGenerator {
  readonly name: string;
  /** Writes the site into `outDir` (index.html at its root) and returns log lines. */
  generate(lead: Lead, outDir: string): Promise<{ lines: string[] }>;
}

export const builtinGenerator: DemoGenerator = {
  name: "builtin",
  async generate(l, outDir) {
    if (!l.demo) throw Error("Create a website draft first");
    // imported lazily: production.ts loads Playwright, which the pitch routes do not otherwise need
    const { portable } = await import("../production");
    const files = unzipSync(portable(l));
    for (const [name, data] of Object.entries(files)) {
      const target = resolve(outDir, name);
      if (!inside(outDir, target)) throw Error("Unsafe file name");
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, data);
    }
    return { lines: [`rendered ${Object.keys(files).length} files from the concept site`] };
  },
};

export type Runner = (cmd: string, args: string[]) => { status: number | null; stdout: string; stderr: string };
const run: Runner = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", shell: process.platform === "win32", timeout: 600_000 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};
const hasDemoScript = (cwd = process.cwd()) => {
  try {
    return !!JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).scripts?.demo;
  } catch {
    return false;
  }
};
/**
 * Wraps `npm run demo -- --template X --client client.json --out DIR` (Track T3). It needs a template id and
 * a static `index.html` in the output; when the script is absent it reports so and publishing falls back to
 * the built-in generator only if the owner asks for it.
 */
export function t3Generator(o: { runner?: Runner; available?: () => boolean } = {}): DemoGenerator {
  return {
    name: "t3",
    async generate(l, outDir) {
      if (!(o.available ?? hasDemoScript)()) throw Error("npm run demo is not available in this checkout (Track T3 is not merged)");
      if (!l.demo) throw Error("Create a website draft first");
      const client = {
        businessName: l.profile.name,
        tagline: l.demo.headline,
        services: l.profile.services
          .split(/[,\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => ({ name })),
        contact: { phone: l.profile.phone || undefined, email: l.profile.email || undefined, hours: l.profile.hours || undefined },
        colors: { accent: l.demo.accent },
        language: "en",
      };
      const work = resolve(process.env.STUDIO_DIR || ".studio", "demo-build");
      mkdirSync(work, { recursive: true });
      const file = join(work, "client-" + randomBytes(6).toString("hex") + ".json");
      writeFileSync(file, JSON.stringify(client));
      try {
        const r = (o.runner ?? run)("npm", ["run", "demo", "--", "--template", l.demo.reference, "--client", file, "--out", outDir]);
        if (r.status !== 0) throw Error("npm run demo failed: " + (r.stderr || r.stdout).split("\n").slice(-3).join(" ").slice(0, 300));
        if (!existsSync(join(outDir, "index.html"))) throw Error("npm run demo produced no static index.html (static export is required)");
        return { lines: r.stdout.split("\n").slice(-5).filter(Boolean) };
      } finally {
        rmSync(file, { force: true });
      }
    },
  };
}

const htmlFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? htmlFiles(join(dir, e.name)) : /\.html?$/i.test(e.name) ? [join(dir, e.name)] : [],
  );

/** Facts the owner holds for this business. Anything claim-like outside them fails the build. */
export const factsOf = (l: Lead) => {
  const p = l.profile;
  return [p.name, p.industry, p.city, p.contact, p.phone, p.email, p.services, p.hours, p.about, ...(l.audit?.findings ?? [])];
};
export class ClaimsError extends Error {
  constructor(public claims: Claim[]) {
    super(
      "Unverified claims found in the demo: " +
        claims
          .slice(0, 5)
          .map((c) => `${c.rule} “${c.text.slice(0, 60)}”`)
          .join("; ") +
        ". Remove them from the draft or add them to the business profile if they are true.",
    );
  }
}
const banner = (name: string, until: string) =>
  `<div role="note" style="background:#111;color:#fff;font:13px/1.4 Arial,sans-serif;padding:8px 14px;text-align:center">Design concept for ${name.replace(/[<>&"']/g, "")} · private preview until ${until} · not the business&rsquo;s live website</div>`;
function prepare(dir: string, l: Lead, expiresAt: number) {
  const until = new Date(expiresAt).toISOString().slice(0, 10);
  const all: Claim[] = [];
  const files = htmlFiles(dir);
  for (const f of files) all.push(...findClaims(readFileSync(f, "utf8"), factsOf(l)));
  if (all.length) throw new ClaimsError(all);
  for (const f of files) {
    let h = readFileSync(f, "utf8");
    if (!/<meta[^>]+name=["']robots["']/i.test(h)) h = h.replace(/<head>/i, '<head><meta name="robots" content="noindex,nofollow,noarchive">');
    if (!h.includes('role="note"')) h = h.replace(/<body([^>]*)>/i, (m) => m + banner(l.profile.name, until));
    writeFileSync(f, h);
  }
  writeFileSync(join(dir, "robots.txt"), "User-agent: *\nDisallow: /\n");
  if (!files.length) throw Error("The demo has no pages");
}

export type Deploy = {
  id: string;
  lead_id: string;
  provider: string;
  slug: string;
  ref: string;
  url: string;
  status: "live" | "expired" | "revoked";
  expires_at: number;
  created_at: string;
  revoked_at: string | null;
  files: number;
  bytes: number;
  note: string;
};
export const MAX_DEMOS_PER_LEAD = 3;

export async function publishDemo(
  leadId: string,
  o: { days: number; origin: string; generator?: DemoGenerator; now?: number },
) {
  const now = o.now ?? Date.now();
  const l = get(leadId);
  if (l.blocked || !activeShare(l, now)) throw Error("Publish an active pitch link first");
  if (!l.demo) throw Error("Create a website draft first");
  if (!Number.isInteger(o.days) || o.days < 1 || o.days > 90) throw Error("Demo lifetime is 1 to 90 days");
  sweepDemos(now);
  const live = list(leadId).filter((d) => d.status === "live");
  if (live.length >= MAX_DEMOS_PER_LEAD) throw Error("This lead already has " + MAX_DEMOS_PER_LEAD + " live demos. Revoke one first");
  const slug = "d" + randomBytes(12).toString("hex");
  const work = resolve(process.env.STUDIO_DIR || ".studio", "demo-build", slug);
  mkdirSync(work, { recursive: true, mode: 0o700 });
  const expiresAt = now + o.days * 86400_000;
  try {
    const g = o.generator ?? builtinGenerator;
    const { lines } = await g.generate(l, work);
    prepare(work, l, expiresAt);
    const stats = dirStats(work);
    const h = host();
    const res = await h.publish({ slug, dir: work, expiresAt, origin: o.origin });
    const id = randomUUID();
    db()
      .prepare(
        `INSERT INTO demo_deploys(id,lead_id,provider,slug,ref,url,status,expires_at,created_at,files,bytes,note)
 VALUES(?,?,?,?,?,?,'live',?,?,?,?,?)`,
      )
      .run(id, leadId, h.name, slug, res.ref, res.url, expiresAt, new Date(now).toISOString(), stats.files, stats.bytes, (g.name + ": " + lines.join(" ")).slice(0, 300));
    record(leadId, "demo", `Demo published (${h.name}) until ${new Date(expiresAt).toISOString().slice(0, 10)} · ${res.url}`, new Date(now).toISOString());
    return list(leadId).find((d) => d.id === id)!;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
export const list = (leadId: string) =>
  db().prepare("SELECT * FROM demo_deploys WHERE lead_id=? ORDER BY rowid DESC").all(leadId) as Deploy[];

async function retire(d: Deploy, status: "expired" | "revoked", now: number) {
  // close the row first: serving checks status, so a failed removal never leaves a reachable demo
  db().prepare("UPDATE demo_deploys SET status=?,revoked_at=? WHERE id=? AND status='live'").run(status, new Date(now).toISOString(), d.id);
  try {
    await host().unpublish(d.ref);
  } catch {
    /* files are removed on the next sweep or by the owner */
  }
}
export async function revokeDemo(leadId: string, id: string, now = Date.now()) {
  const d = list(leadId).find((x) => x.id === id);
  if (!d) throw Error("Demo not found");
  if (d.status !== "live") return d;
  await retire(d, "revoked", now);
  record(leadId, "demo", "Demo revoked · " + d.url, new Date(now).toISOString());
  return list(leadId).find((x) => x.id === id)!;
}
export async function revokeLeadDemos(leadId: string, now = Date.now()) {
  for (const d of list(leadId)) if (d.status === "live") await retire(d, "revoked", now);
}
/** Closes demos past their expiry. Safe to call often. Serving also checks, so a late sweep exposes nothing. */
export function sweepDemos(now = Date.now()) {
  const rows = db().prepare("SELECT * FROM demo_deploys WHERE status='live'").all() as Deploy[];
  let n = 0;
  for (const d of rows) {
    const gone = d.expires_at <= now;
    if (gone || !pitchActive(d.lead_id, now)) {
      void retire(d, gone ? "expired" : "revoked", now);
      n++;
    }
  }
  return n;
}
function pitchActive(leadId: string, now: number) {
  try {
    return !!activeShare(get(leadId), now);
  } catch {
    return false;
  }
}
/**
 * The deploy behind a public slug, only while it is live, unexpired, and the lead still has an active pitch
 * link and has not opted out. Revoking the pitch or suppressing the lead closes the demo with it.
 */
export function liveDemo(slug: string, now = Date.now()): Deploy | undefined {
  const d = db().prepare("SELECT * FROM demo_deploys WHERE slug=? AND status='live'").get(slug) as Deploy | undefined;
  if (!d || d.expires_at <= now) return undefined;
  return pitchActive(d.lead_id, now) ? d : undefined;
}
