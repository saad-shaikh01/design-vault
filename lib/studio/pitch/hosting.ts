import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";

/**
 * Demo hosting sits behind this interface. Nothing in Studio calls a real hosting, DNS or CDN provider:
 * the default is `LocalHost`, which keeps the files in the Studio data directory and serves them from
 * `/d/<slug>/` with noindex headers and an expiry check. A provider adapter (Vercel, Cloudflare Pages) would
 * implement the same two methods and must be switched on explicitly by the owner; none is built in P11.
 */
export type HostInput = {
  slug: string;
  /** Directory of finished static files containing index.html. */
  dir: string;
  expiresAt: number;
  origin: string;
};
export type HostResult = { url: string; ref: string };
export interface DemoHost {
  readonly name: string;
  publish(input: HostInput): Promise<HostResult>;
  unpublish(ref: string): Promise<void>;
}

export const demoRoot = () => resolve(process.env.STUDIO_DIR || ".studio", "demos");
export const slugPattern = /^d[a-f0-9]{24}$/;

export class LocalHost implements DemoHost {
  readonly name = "local";
  async publish(i: HostInput): Promise<HostResult> {
    if (!slugPattern.test(i.slug)) throw Error("Invalid demo address");
    if (!existsSync(join(i.dir, "index.html"))) throw Error("The demo has no index.html");
    const target = join(demoRoot(), i.slug);
    mkdirSync(demoRoot(), { recursive: true, mode: 0o700 });
    rmSync(target, { recursive: true, force: true });
    cpSync(i.dir, target, { recursive: true });
    return { url: `${i.origin}/d/${i.slug}/`, ref: i.slug };
  }
  async unpublish(ref: string) {
    if (slugPattern.test(ref)) rmSync(join(demoRoot(), ref), { recursive: true, force: true });
  }
}

/** Records calls instead of publishing. Used by tests and as the "off" provider. */
export class MockHost implements DemoHost {
  readonly name = "mock";
  published: HostInput[] = [];
  removed: string[] = [];
  async publish(i: HostInput): Promise<HostResult> {
    this.published.push(i);
    return { url: `https://${i.slug}.demos.example.invalid/`, ref: i.slug };
  }
  async unpublish(ref: string) {
    this.removed.push(ref);
  }
}

let current: DemoHost | undefined;
export const host = () => (current ??= new LocalHost());
/** Tests and alternative adapters inject their own host; pass undefined to restore the default. */
export function setHost(h?: DemoHost) {
  current = h;
}

export function dirStats(dir: string): { files: number; bytes: number } {
  let files = 0,
    bytes = 0;
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        files++;
        bytes += statSync(p).size;
      }
    }
  };
  walk(dir);
  return { files, bytes };
}
export const inside = (base: string, path: string) => {
  const b = resolve(base),
    p = resolve(path);
  return p === b || p.startsWith(b + sep);
};
