import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { realpathSync } from "node:fs";
import { demoRoot, inside, slugPattern } from "../../../../lib/studio/pitch/hosting";
import { liveDemo } from "../../../../lib/studio/pitch/demo";
import { unavailablePage } from "../../../../lib/studio/pitch/render";

type Context = { params: Promise<{ slug: string; path?: string[] }> };
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
const headers = (type: string) => ({
  "Content-Type": type,
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  // static demos only: no scripts, no outside requests, nobody can frame them
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'none'",
});
const gone = () =>
  new Response(unavailablePage(), { status: 404, headers: headers("text/html; charset=utf-8") });

/** Public, unauthenticated: the unguessable slug is the credential. Serves a demo only while it is live. */
export async function GET(_req: Request, ctx: Context) {
  try {
    const { slug, path = [] } = await ctx.params;
    if (!slugPattern.test(slug) || !liveDemo(slug)) return gone();
    const base = join(demoRoot(), slug);
    const rel = path.length ? path.map(decodeURIComponent).join("/") : "index.html";
    if (rel.split("/").some((p) => p === ".." || p.startsWith("."))) return gone();
    let file = resolve(base, rel);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file) && !extname(file)) file += ".html";
    if (!existsSync(file) || !inside(base, realpathSync(file))) return gone();
    const type = types[extname(file).toLowerCase()];
    if (!type) return gone();
    return new Response(new Uint8Array(readFileSync(file)), { headers: headers(type) });
  } catch {
    return gone();
  }
}
