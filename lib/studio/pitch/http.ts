import { token as randomToken } from "../http";

/** Headers every public pitch response carries: private, never indexed, locked-down CSP. */
export function pitchResponse(
  body: BodyInit | null,
  o: {
    type?: string;
    nonce?: string;
    status?: number;
    headers?: Record<string, string>;
    media?: boolean;
  } = {},
) {
  const nonce = o.nonce ?? "";
  return new Response(body, {
    status: o.status ?? 200,
    headers: {
      "Content-Type": o.type ?? "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; form-action 'self'; base-uri 'none'; script-src ${nonce ? "'nonce-" + nonce + "'" : "'none'"}`,
      ...o.headers,
    },
  });
}
export const newNonce = randomToken;
