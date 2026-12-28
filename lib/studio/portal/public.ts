import { response, localPost, limited } from "../http";
import { disposition, UploadError } from "./files";
import { LIMITS, portalLimiter } from "./limit";
import { recordOpen, resolveLink, type PortalLink } from "./links";
import { messagePage, renderPortal } from "./render";
import {
  addMessage, briefSchema, CapError, decideApproval, getProject, projectEvent, requestRevision, saveProject, setChecklistItem, ID, type Project,
} from "./projects";
import { addFile, fileOf, readFile, uploadRequestLimit } from "./uploads";
import { canDownloadFinal, submitReferral, submitTestimonial } from "./delivery";
import { z } from "zod";

const enabled = () => !!process.env.STUDIO_PASSWORD;
const ipOf = (r: Request) => (r.headers.get("x-forwarded-for")?.split(",")[0] || r.headers.get("x-real-ip") || "local").trim().slice(0, 64);
const html = (body: string, status = 200, extra: Record<string, string> = {}) => {
  const r = response(body, undefined, "", status);
  for (const [k, v] of Object.entries(extra)) r.headers.set(k, v);
  return r;
};
const notFound = () => html(messagePage("Link not found", "This link is not valid. It may have been mistyped or withdrawn. If you need a new one, ask your web designer."), 404);
const expiredPage = (who: string) => html(messagePage("This link has expired", `Please ask ${who || "your web designer"} for a new portal link.`), 410);
const tooMany = (seconds: number) =>
  html(messagePage("Too many requests", "Please wait a moment and try again."), 429, { "Retry-After": String(seconds) });

function guard(req: Request, kind: "read" | "write") {
  const { max, windowMs } = LIMITS[kind]();
  const wait = portalLimiter.take(`${kind}:${ipOf(req)}`, max, windowMs);
  return wait ? tooMany(wait) : undefined;
}
/** Resolves a link or returns the response to send. Unknown, revoked and malformed tokens look identical and are rate limited per address. */
function open(req: Request, token: string): { link: PortalLink; project: Project } | Response {
  const r = resolveLink(token);
  if (r.state === "ok") return r;
  if (r.state === "expired") return expiredPage("");
  const m = LIMITS.miss();
  const wait = portalLimiter.take(`miss:${ipOf(req)}`, m.max, m.windowMs);
  return wait ? tooMany(wait) : notFound();
}

export async function portalGet(req: Request, token: string, part: string[]) {
  if (!enabled()) return notFound();
  const limited429 = guard(req, "read");
  if (limited429) return limited429;
  const found = open(req, token);
  if (found instanceof Response) return found;
  const { link, project } = found;
  if (part.length === 0) {
    recordOpen(link);
    const q = new URL(req.url).searchParams;
    return html(renderPortal(token, getProject(project.id), link, { ok: q.get("sent") ? FLASH[q.get("sent")!] : undefined }));
  }
  if (part.length === 2 && part[0] === "file") return download(project, part[1]);
  return notFound();
}
const FLASH: Record<string, string> = {
  upload: "File received. Thank you.",
  brief: "Brief saved.",
  provided: "Thanks, we have noted that.",
  revision: "Revision request sent.",
  approve: "Approved. Thank you.",
  changes: "Your change request was sent.",
  message: "Message sent.",
  testimonial: "Thank you for your testimonial.",
  referral: "Thank you. We will reach out to them.",
};

async function download(project: Project, id: string) {
  // the file must belong to THIS project; final files also need delivery
  const f = fileOf(project.id, id);
  if (!f) return notFound();
  if (f.direction === "studio" && !(f.released_at && canDownloadFinal(project))) return notFound();
  const data = await readFile(f);
  if (!data) return notFound();
  projectEvent(project.id, "client", "file downloaded", f.name);
  return new Response(Buffer.from(data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": disposition(f.name),
      "Content-Length": String(data.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};
const see = (token: string, sent: string, anchor = "") => new Response(null, { status: 303, headers: { Location: `/portal/${token}?sent=${sent}${anchor}`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" } });

export async function portalPost(req: Request, token: string, part: string[]) {
  if (!enabled() || part.length) return notFound();
  const limited429 = guard(req, "write");
  if (limited429) return limited429;
  const found = open(req, token);
  if (found instanceof Response) return found;
  const { link, project } = found;
  const show = (error: string, status = 400) => html(renderPortal(token, getProject(project.id), link, { error }), status);
  try {
    localPost(req);
    const multipart = (req.headers.get("content-type") || "").startsWith("multipart/form-data");
    const declared = Number(req.headers.get("content-length") || 0);
    const max = multipart ? uploadRequestLimit() : 60_000;
    if (declared > max) return show("That request is too large.", 413);
    const f = await (await limited(req, max)).formData();
    const intent = str(f, "intent");
    const p = getProject(project.id);
    if (p.status === "closed") return notFound();
    switch (intent) {
      case "upload": {
        const up = LIMITS.upload();
        const wait = portalLimiter.take(`upload:${link.id}`, up.max, up.windowMs);
        if (wait) return tooMany(wait);
        const file = f.get("file");
        if (!(file instanceof File) || !file.name) throw new UploadError("empty", "Choose a file first.");
        // reject early on the declared size, then check the real bytes
        await addFile(p.id, "client", { name: file.name, data: new Uint8Array(await file.arrayBuffer()), checklistId: str(f, "checklist") || null }, "client");
        return see(token, "upload", "#needs");
      }
      case "brief": {
        const brief = briefSchema.parse(Object.fromEntries(Object.keys(briefSchema.shape).map((k) => [k, str(f, k)])));
        saveProject(p.id, { brief }, "client");
        return see(token, "brief", "#needs");
      }
      case "provided": {
        setChecklistItem(p.id, str(f, "checklist"), { status: "provided" }, "client");
        return see(token, "provided", "#needs");
      }
      case "revision": {
        if (p.status === "delivered") throw Error("This project is delivered. Send a message for further changes.");
        requestRevision(p.id, { title: str(f, "title"), detail: str(f, "detail") }, "client");
        return see(token, "revision", "#revisions");
      }
      case "approve":
      case "changes": {
        const id = str(f, "approval");
        if (!ID.test(id)) throw Error("Approval not found");
        decideApproval(p.id, id, { approve: intent === "approve", name: str(f, "name"), comment: str(f, "comment") });
        return see(token, intent, "#approvals");
      }
      case "message": {
        addMessage(p.id, "client", str(f, "body"));
        return see(token, "message", "#messages");
      }
      case "testimonial": {
        if (p.status !== "delivered") return notFound();
        submitTestimonial(p.id, { text: str(f, "text"), author: str(f, "author"), mayPublish: str(f, "publish") === "yes" });
        return see(token, "testimonial", "#thanks");
      }
      case "referral": {
        if (p.status !== "delivered") return notFound();
        submitReferral(p.id, { name: str(f, "name"), business: str(f, "business"), contact: str(f, "contact"), note: str(f, "note") });
        return see(token, "referral", "#thanks");
      }
      default:
        return notFound();
    }
  } catch (e) {
    if (e instanceof UploadError) return show(e.message, e.code === "too_large" ? 413 : 400);
    if (e instanceof CapError) return show(e.message, 400);
    if (e instanceof z.ZodError) return show(e.issues.map((i) => i.message).join(" "), 400);
    const known = e instanceof Error && /Request too large|Origin|Say what|already|not found|closed|delivered|looks like a password|Empty request|Write a message/i.test(e.message);
    return show(known ? (/Origin/.test((e as Error).message) ? "That request could not be verified. Reload the page and try again." : (e as Error).message) : "Could not save that. Check the form and try again.", 400);
  }
}
