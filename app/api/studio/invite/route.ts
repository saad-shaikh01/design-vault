import { limited, localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { clientKey } from "../../../../lib/studio/security/limit";
import { acceptInvitation, inspectInvitation, login } from "../../../../lib/studio/team/users";
import { sessionCookies, withCookies } from "../../../../lib/studio/team/cookies";

/** Public: tells the accept page whether a link still works (and for which email). Invalid, used, revoked and expired look the same. */
export async function GET(r: Request) {
  const i = inspectInvitation(new URL(r.url).searchParams.get("token") ?? "");
  return i ? json(i) : json({ error: "This invitation link is not valid or has expired" }, 404);
}
/** Public: the invitation token is the credential. Consumes it once, creates the account with the invited role and signs in. */
export async function POST(r: Request) {
  try {
    localPost(r);
    const b = (await (await limited(r, 4_000)).json()) as { token?: string; name?: string; password?: string };
    const user = acceptInvitation(String(b.token ?? ""), { name: String(b.name ?? ""), password: String(b.password ?? "") });
    const s = login(user.email, String(b.password), { ip: clientKey(r), ua: r.headers.get("user-agent") ?? "" });
    return withCookies(json({ ok: true, name: user.name, role: user.role }), sessionCookies(r, s.token, s.csrf));
  } catch (e) {
    return fail(e);
  }
}
