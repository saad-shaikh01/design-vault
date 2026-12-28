import { deny, operator, principalOf } from "../../../../lib/studio/auth";
import { localPost, limited } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { roleHelp, roleLabel } from "../../../../lib/studio/team/roles";
import { getPrefs, setPrefs } from "../../../../lib/studio/team/prefs";
import { db } from "../../../../lib/studio/store";

function me(r: Request) {
  const p = principalOf(r)!;
  const email = p.via === "session" ? (db().prepare("SELECT email FROM users WHERE id=?").get(p.id) as { email: string } | undefined)?.email ?? "" : "";
  return { id: p.id, name: p.name, email, role: p.role, roleLabel: roleLabel[p.role], roleHelp: roleHelp[p.role], via: p.via, prefs: getPrefs(p) };
}
/** The signed-in person (role and saved preferences). Every role may read and change its own. */
export async function GET(r: Request) {
  if (!operator(r)) return deny(r);
  return json(me(r));
}
export async function POST(r: Request) {
  if (!operator(r)) return deny(r);
  try {
    localPost(r);
    const b = (await (await limited(r, 2_000)).json()) as { prefs?: unknown };
    setPrefs(principalOf(r)!, b.prefs);
    return json(me(r));
  } catch (e) {
    return fail(e);
  }
}
