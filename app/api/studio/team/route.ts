import { z } from "zod";
import { principalOf } from "../../../../lib/studio/auth";
import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { listAudit } from "../../../../lib/studio/team/audit";
import { activeSessions, createInvitation, endSessions, listInvitations, listUsers, resetPassword, revokeInvitation, setDisabled, setRole } from "../../../../lib/studio/team/users";

const actor = (r: Request) => {
  const p = principalOf(r)!;
  return { id: p.id, name: p.name, role: p.role };
};
const state = (q?: URLSearchParams) => ({
  users: listUsers().map((u) => ({ ...u, sessions: activeSessions(u.id) })),
  invitations: listInvitations(),
  audit: listAudit({ actor: q?.get("actor") || undefined, before: Number(q?.get("before")) || undefined, limit: 100 }),
});
/** Owner only (enforced by the role matrix in operator()): people, invitations and the audit trail. */
export const GET = (r: Request) => ownerGet(r, (q) => state(q));
export const POST = (r: Request) =>
  ownerPost(r, (b, origin) => {
    const a = actor(r);
    const id = () => z.string().min(1).max(80).parse(b.id);
    let message = "";
    let invite: { link: string; expiresAt: string } | undefined;
    switch (b.op) {
      case "invite": {
        const i = createInvitation(a, { email: String(b.email ?? ""), role: String(b.role ?? ""), hours: Number(b.hours) || undefined });
        invite = { link: `${origin}/studio/invite/${i.token}`, expiresAt: i.expiresAt };
        message = "Invitation created. Copy the link now: it is not shown again.";
        break;
      }
      case "revoke-invite": revokeInvitation(a, id()); message = "Invitation revoked"; break;
      case "role": setRole(a, id(), String(b.role ?? "")); message = "Role updated"; break;
      case "disable": setDisabled(a, id(), true); message = "User disabled and signed out"; break;
      case "enable": setDisabled(a, id(), false); message = "User enabled"; break;
      case "end-sessions": endSessions(a, id()); message = "Signed out everywhere"; break;
      case "reset-password": resetPassword(a, id(), String(b.password ?? "")); message = "Password changed. The user was signed out."; break;
      default: throw Error("Action unavailable");
    }
    return { message, invite, ...state() };
  });
