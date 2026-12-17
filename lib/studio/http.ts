import { randomBytes } from "node:crypto";
export const token = () => randomBytes(24).toString("hex");
export function response(
  body: BodyInit,
  type = "text/html; charset=utf-8",
  nonce = "",
  status = 200,
) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; frame-ancestors 'self'; form-action 'self'; base-uri 'none'; script-src ${nonce ? "'nonce-" + nonce + "'" : "'none'"}`,
    },
  });
}
export function localPost(r: Request) {
  const origin = r.headers.get("origin");
  if (
    !origin ||
    new URL(origin).host !== r.headers.get("host") ||
    r.headers.get("sec-fetch-site") === "cross-site"
  )
    throw Error("Origin mismatch");
}
export async function limited(r: Request | Response, max = 5_000_000) {
  const reader = r.body?.getReader();
  if (!reader) throw Error("Empty request");
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((n += value.length) > max) {
      await reader.cancel();
      throw Error("Request too large");
    }
    parts.push(value);
  }
  return new Response(Buffer.concat(parts), {
    headers: { "Content-Type": r.headers.get("content-type") || "" },
  });
}
