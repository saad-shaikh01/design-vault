import { NextResponse, type NextRequest } from "next/server";
import { operator } from "./lib/studio/auth";
export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (/^\/p\/[a-f0-9]{48}(\/[a-z0-9-]+)?$/.test(path))
    return NextResponse.next();
  // public proposal (/q) and invoice (/i) pages: the unguessable token is the credential
  if (/^\/(q|i)\/[a-f0-9]{48}(\/pdf)?$/.test(path)) return NextResponse.next();
  // client portal (P15): the unguessable token is the credential; file downloads sit under it
  if (/^\/portal\/[a-f0-9]{48}(\/file\/[a-f0-9]{24})?$/.test(path)) return NextResponse.next();
  // public unsubscribe page: the token is the credential
  if (/^\/u\/[a-f0-9]{48}$/.test(path)) return NextResponse.next();
  if (
    !process.env.STUDIO_PASSWORD &&
    !path.startsWith("/api/studio") &&
    !path.startsWith("/studio")
  )
    return NextResponse.next();
  if (!process.env.STUDIO_PASSWORD || process.env.STUDIO_PASSWORD.length < 16)
    return new NextResponse(
      "Set STUDIO_PASSWORD (16+ characters) in .env.local and restart. Sign in as owner.",
      { status: 503 },
    );
  if (!operator(req))
    return new NextResponse("Sign in as owner", {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Basic realm="DesignVault", charset="UTF-8"',
      },
    });
  const res = NextResponse.next();
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("X-Frame-Options", "SAMEORIGIN");
  return res;
}
