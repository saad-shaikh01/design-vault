import { response } from "../../../lib/studio/http";
import { tokenLead } from "../../../lib/studio/messaging/unsubscribe";
import { unsubscribe } from "../../../lib/studio/messaging/optout";

type Ctx = { params: Promise<{ token: string }> };
const valid = (t: string) => /^[a-f0-9]{48}$/.test(t);
const page = (title: string, body: string, status = 200) =>
  response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>
body{font:16px/1.55 Arial,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f6fa;color:#18253b}
main{max-width:30rem;margin:24px;padding:32px;background:#fff;border:1px solid #d7dfeb;border-radius:14px}
h1{font-size:24px;margin:0 0 12px;letter-spacing:-.03em}p{color:#51637c;margin:0 0 20px}
button{font:inherit;font-weight:600;padding:11px 18px;border-radius:9px;border:0;background:#2853db;color:#fff;cursor:pointer}
button:focus-visible{outline:3px solid #8ca6ff;outline-offset:2px}
</style></head><body><main>${body}</main></body></html>`,
    "text/html; charset=utf-8",
    "",
    status,
  );
const unknown = () =>
  page("Link not found", "<h1>This link is not valid</h1><p>It may have been mistyped or removed. No action was taken.</p>", 404);
const done = () =>
  page(
    "Unsubscribed",
    '<h1>You are unsubscribed</h1><p>You will not receive further messages from us. If this was a mistake, reply to the original message and we will talk.</p>',
  );

/** Shows a confirmation. Unsubscribing only happens on POST, so link scanners cannot opt people out. */
export async function GET(_: Request, { params }: Ctx) {
  const { token } = await params;
  if (!valid(token) || !tokenLead(token)) return unknown();
  return page(
    "Unsubscribe",
    `<h1>Unsubscribe</h1><p>Confirm that you do not want to receive further messages from us.</p><form method="post"><button type="submit">Unsubscribe</button></form>`,
  );
}
/** One-click (RFC 8058 List-Unsubscribe-Post) and the confirmation form both post here. */
export async function POST(_: Request, { params }: Ctx) {
  const { token } = await params;
  if (!valid(token) || !unsubscribe(token)) return unknown();
  return done();
}
