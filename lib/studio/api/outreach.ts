import { z } from "zod";
import { provider, pitchCopy } from "../ai";
import { link, log, offer } from "../model";
import { token } from "../http";
import { channels } from "../outreach";
import type { Lead } from "../model";
import { json, text } from "./common";
import { suppressLead } from "../messaging/optout";
import { usageState } from "./usage";
import { revokeLeadDemos } from "../pitch/demo";

/**
 * Pitch and outreach operations on one lead.
 * Returns true when the lead was changed and must be saved, a Response to
 * answer directly, or false when the op belongs to another domain.
 */
export async function outreachOp(
  op: string,
  l: Lead,
  b: Record<string, unknown>,
): Promise<boolean | Response> {
  if (op === "rewrite") {
    const engine = provider.parse(b.engine);
    if (
      engine === "local" ||
      l.blocked ||
      !l.share ||
      l.share.expires <= Date.now()
    )
      throw Error("Select an active pitch and a model");
    const channel = z.enum(channels).parse(b.channel);
    return json({
      ...(await pitchCopy(engine, l.share, channel)),
      ...usageState(),
    });
  }
  if (op === "block" || op === "revoke") {
    if (op === "block") {
      // suppresses the lead's email and phone and cancels everything queued for it
      suppressLead(l, "Do not contact");
      return true;
    }
    delete l.share;
    await revokeLeadDemos(l.id);
    log(l, "Link revoked");
    return true;
  }
  if (op === "publish") {
    if (!l.demo || l.blocked)
      throw Error("An active prospect and a draft are required");
    const days = z.coerce.number().int().min(1).max(90).parse(b.days),
      proposal = offer.parse(b);
    const old = l.share;
    const keep =
      old &&
      old.accepted &&
      old.offer.price === proposal.price &&
      old.offer.scope === proposal.scope &&
      old.offer.timeline === proposal.timeline;
    l.share = {
      demo: l.demo,
      profile: l.profile,
      offer: proposal,
      audit: l.audit,
      token: token(),
      expires: Date.now() + days * 86400000,
      tracking: b.tracking === true,
      accepted: keep ? old.accepted : undefined,
    };
    if (!keep) l.paid = false;
    log(l, "Published new private link · USD " + proposal.price);
    return true;
  }
  if (op === "sent") {
    if (l.blocked || !l.share || l.share.expires <= Date.now())
      throw Error("No active pitch");
    const channel = z.enum(channels).parse(b.channel);
    l.channel = channel;
    l.sent++;
    if (["New", "Qualified", "Demo ready"].includes(l.stage))
      l.stage = "Contacted";
    l.follow = z.union([z.iso.date(), z.literal("")]).parse(b.follow);
    log(l, channel + " sent · " + text.parse(b.body));
    return true;
  }
  if (op === "billing" && l.share?.accepted) {
    l.paid = z.boolean().parse(b.paid);
    l.share.offer.delivery = link.parse(b.delivery);
    log(
      l,
      "Payment " + (l.paid ? "recorded" : "pending") + " · handover updated",
    );
    return true;
  }
  return false;
}
