import { NextResponse } from "next/server";
import { limited } from "../../../../../lib/studio/http";
import { handleResend, MAX_HOOK_BYTES } from "../../../../../lib/studio/inbox/webhooks";

export const dynamic = "force-dynamic";
/** Public endpoint: the Svix signature over the raw body is the credential. */
export async function POST(r: Request) {
  const len = Number(r.headers.get("content-length") || 0);
  if (len > MAX_HOOK_BYTES) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let raw: string;
  try {
    raw = await (await limited(r, MAX_HOOK_BYTES)).text();
  } catch {
    return NextResponse.json({ error: "Too large" }, { status: 413 });
  }
  const out = handleResend(raw, r.headers);
  return NextResponse.json(out.body, { status: out.status, headers: { "Cache-Control": "no-store" } });
}
