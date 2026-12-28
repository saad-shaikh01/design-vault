import { z } from "zod";
import { suppressLead } from "../../../../lib/studio/messaging/optout";
import {
  shared,
  save,
  asset,
  readAsset,
  count,
} from "../../../../lib/studio/store";
import {
  response,
  token,
  localPost,
  limited,
} from "../../../../lib/studio/http";
import { site, pages, escape as e } from "../../../../lib/studio/site";
import { pitch } from "../../../../lib/studio/pitch";
import { log } from "../../../../lib/studio/model";
import { image } from "../../../../lib/studio/audit";
import { notifyPitchOpened } from "../../../../lib/studio/notify/events";
type Context = { params: Promise<{ token: string; part?: string[] }> };
const missing = () => response("Preview unavailable", "text/plain", "", 404);
function present(l: ReturnType<typeof shared>, message = "") {
  const s = l.share,
    nonce = token();
  const action = `action="/p/${s.token}" method="post"`;
  const portal = `${
    s.accepted
      ? `<p>Proposal accepted by ${e(s.accepted)}</p>
 <form ${action}><label>Goals, audience and brand notes<textarea name="brief" maxlength="1800" required></textarea></label><button name="intent" value="brief">Submit brief</button></form>
 <form ${action} enctype="multipart/form-data"><label>Approved logo or photo<input type="file" name="photo" accept="image/png,image/jpeg,image/webp" required></label><button name="intent" value="upload">Send image</button></form>
 ${s.approved ? `<p>Design approved by ${e(s.approved)}</p>` : `<form ${action}><label>Your name<input name="name" required maxlength="100"></label><button name="intent" value="approve">Approve design</button></form>`}
 ${s.offer.delivery ? `<a href="${e(s.offer.delivery)}">Open handover files ↗</a>` : ""}`
      : `<form ${action}><label>Your name<input name="name" required maxlength="100"></label><button name="intent" value="accept">Accept proposal</button></form>`
  }
 <form ${action}><label>Page<select name="page">${pages.map((k) => `<option>${k}</option>`).join("")}</select></label><label>Requested changes<textarea name="feedback" maxlength="1800" required></textarea></label><button name="intent" value="revision">Request revision</button></form>
 <form ${action}><button name="intent" value="stop">Stop outreach and close link</button></form>`;
  return response(pitch(s, !!l.paid, nonce, message, portal), undefined, nonce);
}
export async function GET(req: Request, ctx: Context) {
  try {
    const { token: key, part = [] } = await ctx.params;
    if (!process.env.STUDIO_PASSWORD || part.length > 1) return missing();
    const l = shared(key),
      s = l.share,
      page = part[0],
      root = "/p/" + key + "/";
    if (s.tracking && (!page || page === "home")) {
      count(key, !page);
      if (!page) notifyPitchOpened(l.id, req.headers.get("user-agent") ?? "");
    }
    if (!page) return present(l);
    if (pages.includes(page))
      return response(
        site(
          s.profile,
          s.demo,
          page,
          (k) => root + k,
          s.demo.art ? root + "art" : "",
        ),
      );
    const id =
      page === "art"
        ? s.demo.art
        : page === "before-desktop" || page === "before-mobile"
          ? s.audit?.images[page.slice(7)]
          : null;
    return id
      ? response(new Uint8Array(readAsset(id, l.id)), "image/webp")
      : missing();
  } catch {
    return missing();
  }
}
export async function POST(req: Request, ctx: Context) {
  try {
    localPost(req);
    const { token: key, part } = await ctx.params;
    if (!process.env.STUDIO_PASSWORD || part?.length) return missing();
    const l = shared(key),
      s = l.share;
    const f = await (await limited(req)).formData();
    const intent = f.get("intent"),
      name = () => z.string().trim().min(1).max(100).parse(f.get("name"));
    const note = (field: string) =>
      z.string().trim().min(1).max(1800).parse(f.get(field));
    if (intent === "stop") {
      // suppresses their contact details and cancels anything queued for them
      suppressLead(l, "Client opted out");
      save({ ...l, share: undefined });
      return response(
        "Your preference is saved. This link is closed.",
        "text/plain",
      );
    }
    if (l.events.length >= 1000) return missing();
    if (intent === "accept" && !s.accepted) {
      s.accepted = name();
      l.stage = "Won";
      l.follow = "";
      log(
        l,
        "Accepted by " +
          s.accepted +
          " · USD " +
          s.offer.price +
          " · " +
          s.offer.scope +
          " · " +
          s.offer.timeline,
      );
    } else if (intent === "revision") {
      delete s.approved;
      log(
        l,
        "Revision · " +
          z
            .enum(["home", "about", "services", "contact"])
            .parse(f.get("page")) +
          " · " +
          note("feedback"),
      );
    } else if (s.accepted && intent === "approve" && !s.approved) {
      s.approved = name();
      log(l, "Approved by " + s.approved);
    } else if (s.accepted && intent === "brief")
      log(l, "Client brief · " + note("brief"));
    else if (s.accepted && intent === "upload") {
      const file = f.get("photo");
      if (!(file instanceof File) || l.files.length >= 15) return missing();
      const data = await image(new Uint8Array(await file.arrayBuffer()));
      l.files.push({ id: asset(l.id, data), name: file.name.slice(0, 100) });
      log(l, "Client supplied an image");
    } else return missing();
    save(l);
    return present(l, "Saved. Thank you for your response.");
  } catch {
    return response(
      "Could not save. Refresh the original link and check your input. Images must be under 4 MB.",
      "text/plain",
      "",
      400,
    );
  }
}
