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
import { isBot } from "../../../../lib/studio/pitch/bots";
import { pitchResponse } from "../../../../lib/studio/pitch/http";
import {
  accessCookie,
  accessValue,
  attemptAllowed,
  attemptFailed,
  checkPassword,
  hasAccess,
  pitchOptions,
} from "../../../../lib/studio/pitch/access";
import {
  clientAddress,
  recordBeacon,
  recordOpen,
  visitorKey,
} from "../../../../lib/studio/pitch/events";
import { serveVideo } from "../../../../lib/studio/pitch/media";
import { readPitchSettings } from "../../../../lib/studio/pitch/settings";
import { gatePage, unavailablePage } from "../../../../lib/studio/pitch/render";
import { liveDemo, list as demoList } from "../../../../lib/studio/pitch/demo";
type Context = { params: Promise<{ token: string; part?: string[] }> };
const missing = () => pitchResponse(unavailablePage(), { status: 404 });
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
  const o = pitchOptions(l.id);
  const demo = demoList(l.id).find((d) => liveDemo(d.slug));
  const ext = {
    booking: s.offer.booking || readPitchSettings().booking || undefined,
    video:
      o.videoFile || o.videoUrl
        ? { src: o.videoFile ? `/p/${s.token}/video` : undefined, url: o.videoUrl || undefined }
        : undefined,
    demoUrl: demo?.url,
  };
  return pitchResponse(pitch(s, !!l.paid, nonce, message, portal, ext), { nonce });
}
const gated = (key: string, message = "", status = 200) => {
  const nonce = token();
  return pitchResponse(gatePage(key, nonce, message), { status });
};
export async function GET(req: Request, ctx: Context) {
  try {
    const { token: key, part = [] } = await ctx.params;
    if (!process.env.STUDIO_PASSWORD || part.length > 1) return missing();
    const l = shared(key),
      s = l.share,
      page = part[0],
      root = "/p/" + key + "/",
      o = pitchOptions(l.id);
    if (!hasAccess(req, key, o))
      return page ? pitchResponse("Password required", { type: "text/plain", status: 401 }) : gated(key, "", 401);
    const ua = req.headers.get("user-agent");
    const human = !isBot(ua);
    if (s.tracking && human && (!page || page === "home")) count(key, !page);
    if (!page) {
      if (s.tracking && human) {
        // P12 alert seam: one owner notification per counted open (P11 already drops duplicate and bot opens)
        const r = recordOpen(l, key, visitorKey(key, clientAddress(req), ua ?? ""));
        if (r === "counted") {
          try {
            notifyPitchOpened(l.id, ua ?? "");
          } catch {
            /* an alert failure never breaks the pitch page */
          }
        }
      }
      return present(l);
    }
    if (page === "video") {
      const v = serveVideo(l.id, req.headers.get("range"), {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      });
      return v ?? missing();
    }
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
/** Section and time events from the page's own script. Always answers 204 so it cannot be probed. */
async function beacon(req: Request, key: string) {
  const none = new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  try {
    const ua = req.headers.get("user-agent");
    if (isBot(ua)) return none;
    const l = shared(key);
    if (!l.share.tracking || !hasAccess(req, key, pitchOptions(l.id))) return none;
    const body = await (await limited(req, 2_000)).json();
    recordBeacon(l, key, visitorKey(key, clientAddress(req), ua ?? ""), body);
  } catch {
    /* ignored on purpose */
  }
  return none;
}
export async function POST(req: Request, ctx: Context) {
  try {
    localPost(req);
    const { token: key, part } = await ctx.params;
    if (!process.env.STUDIO_PASSWORD) return missing();
    if (part?.length === 1 && part[0] === "t") return beacon(req, key);
    if (part?.length) return missing();
    const l = shared(key),
      s = l.share;
    const opts = pitchOptions(l.id);
    const f = await (await limited(req)).formData();
    if (f.get("intent") === "unlock") {
      if (!opts.pwHash) return Response.redirect(new URL("/p/" + key, req.url), 303);
      if (!attemptAllowed(key))
        return gated(key, "Too many attempts. Try again in a few minutes.", 429);
      if (!checkPassword(opts, String(f.get("password") ?? ""))) {
        attemptFailed(key);
        return gated(key, "That password is not correct.", 401);
      }
      const secure =
        new URL(req.url).protocol === "https:" ||
        req.headers.get("x-forwarded-proto") === "https";
      const res = new Response(null, {
        status: 303,
        headers: {
          Location: "/p/" + key,
          "Set-Cookie": accessCookie(key, accessValue(key, opts), secure),
          "Cache-Control": "private, no-store",
        },
      });
      return res;
    }
    if (!hasAccess(req, key, opts)) return gated(key, "", 401);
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
