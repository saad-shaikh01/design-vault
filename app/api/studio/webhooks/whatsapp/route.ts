import { NextResponse } from "next/server";
import { limited } from "../../../../../lib/studio/http";
import { handleWhatsApp, MAX_HOOK_BYTES, verifyWhatsAppSubscription } from "../../../../../lib/studio/inbox/webhooks";

export const dynamic = "force-dynamic";
/** Meta's subscription handshake: answers with the challenge only for the configured verify token. */
export function GET(r: Request) {
  const out = verifyWhatsAppSubscription(new URL(r.url).searchParams);
  if (out.text !== undefined) return new Response(out.text, { status: out.status, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  return NextResponse.json(out.body, { status: out.status });
}
/** Public endpoint: the X-Hub-Signature-256 HMAC over the raw body is the credential. */
export async function POST(r: Request) {
  const len = Number(r.headers.get("content-length") || 0);
  if (len > MAX_HOOK_BYTES) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let raw: string;
  try {
    raw = await (await limited(r, MAX_HOOK_BYTES)).text();
  } catch {
    return NextResponse.json({ error: "Too large" }, { status: 413 });
  }
  const out = handleWhatsApp(raw, r.headers);
  return NextResponse.json(out.body, { status: out.status, headers: { "Cache-Control": "no-store" } });
}
