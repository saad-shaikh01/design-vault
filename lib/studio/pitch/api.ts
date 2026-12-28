import { z } from "zod";
import { get, save } from "../store";
import { log } from "../model";
import { record } from "../api/workspace";
import { activeShare } from "../messaging/vars";
import { alerts, markAlertsRead, summary } from "./events";
import { pitchOptions, setPassword } from "./access";
import { removeVideo, setVideoUrl, storeVideo } from "./media";
import { host } from "./hosting";
import { list, publishDemo, revokeDemo, sweepDemos, type DemoGenerator } from "./demo";
import { readPitchSettings, savePitchSettings } from "./settings";

const id = z.uuid();
export function pitchState(leadId: string) {
  const l = get(leadId);
  sweepDemos();
  const o = pitchOptions(leadId);
  const s = l.share;
  return {
    active: !!activeShare(l),
    expires: s?.expires ?? 0,
    token: s?.token ?? "",
    tracking: !!s?.tracking,
    stats: s ? summary(leadId, s.token) : undefined,
    alerts: alerts(leadId),
    password: !!o.pwHash,
    video: { url: o.videoUrl, name: o.videoName, size: o.videoSize, uploaded: !!o.videoFile },
    settings: readPitchSettings(),
    hosting: { provider: host().name },
    demos: list(leadId),
    accepted: s?.accepted ?? "",
    lead: { version: l.version },
  };
}

/** JSON operations on one lead's pitch controls. Video upload arrives as multipart through `upload`. */
export async function pitchOp(
  op: string,
  b: Record<string, unknown>,
  ctx: { origin: string; generator?: DemoGenerator },
) {
  const leadId = id.parse(b.id);
  if (op === "state") return pitchState(leadId);
  if (op === "read-alerts") {
    markAlertsRead(leadId);
    return pitchState(leadId);
  }
  if (op === "settings") {
    savePitchSettings({ booking: b.booking, demoDays: b.demoDays });
    return pitchState(leadId);
  }
  const l = get(leadId);
  if (op === "expiry") {
    if (!activeShare(l)) throw Error("There is no active link to change");
    const days = z.coerce.number().int().min(1).max(90).parse(b.days);
    l.share!.expires = Date.now() + days * 86400_000;
    log(l, `Pitch link expiry set to ${new Date(l.share!.expires).toISOString().slice(0, 10)}`);
    save(l);
    return pitchState(leadId);
  }
  if (op === "password") {
    const pw = z.string().max(100).parse(b.password ?? "");
    setPassword(leadId, pw);
    record(leadId, "pitch", pw ? "Pitch link password set" : "Pitch link password removed");
    return pitchState(leadId);
  }
  if (op === "video-url") {
    setVideoUrl(leadId, z.string().max(1200).parse(b.url));
    return pitchState(leadId);
  }
  if (op === "video-remove") {
    removeVideo(leadId);
    return pitchState(leadId);
  }
  if (op === "demo-publish") {
    await publishDemo(leadId, {
      days: z.coerce.number().int().parse(b.days ?? readPitchSettings().demoDays),
      origin: ctx.origin,
      generator: ctx.generator,
    });
    return pitchState(leadId);
  }
  if (op === "demo-revoke") {
    await revokeDemo(leadId, id.parse(b.demoId));
    return pitchState(leadId);
  }
  throw Error("Action unavailable");
}
export function uploadVideo(leadId: string, name: string, data: Uint8Array) {
  get(leadId);
  storeVideo(leadId, name, data);
  record(leadId, "pitch", "Walkthrough video uploaded");
  return pitchState(leadId);
}
