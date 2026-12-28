import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, statSync, createReadStream, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pitchOptions, savePitchOptions } from "./access";
import { link } from "../model";

export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const root = () => resolve(process.env.STUDIO_DIR || ".studio", "pitch-media");

/** Container check by magic bytes; the file name and declared type are not trusted. */
export function videoKind(b: Uint8Array): "mp4" | "webm" | undefined {
  if (b.length > 12 && String.fromCharCode(b[4], b[5], b[6], b[7]) === "ftyp") return "mp4";
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  return undefined;
}
export function storeVideo(leadId: string, name: string, data: Uint8Array) {
  if (data.length === 0) throw Error("The video file is empty");
  if (data.length > MAX_VIDEO_BYTES) throw Error("The video is larger than 25 MB. Trim it or use a video link");
  const kind = videoKind(data);
  if (!kind) throw Error("Upload an MP4 or WebM video");
  removeVideoFile(leadId);
  const dir = join(root(), leadId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = randomBytes(12).toString("hex") + "." + kind;
  writeFileSync(join(dir, file), data);
  savePitchOptions({
    ...pitchOptions(leadId),
    videoFile: file,
    videoName: name.replace(/[^\w .-]/g, "").replace(/\.{2,}/g, ".").slice(0, 80) || "walkthrough." + kind,
    videoSize: data.length,
    videoUrl: "",
  });
}
export function setVideoUrl(leadId: string, url: string) {
  const v = link.parse(url);
  removeVideoFile(leadId);
  savePitchOptions({ ...pitchOptions(leadId), videoUrl: v, videoFile: "", videoName: "", videoSize: 0 });
}
function removeVideoFile(leadId: string) {
  const o = pitchOptions(leadId);
  if (o.videoFile) rmSync(join(root(), leadId, o.videoFile), { force: true });
}
export function removeVideo(leadId: string) {
  removeVideoFile(leadId);
  savePitchOptions({ ...pitchOptions(leadId), videoUrl: "", videoFile: "", videoName: "", videoSize: 0 });
}
/** Everything stored for a lead (used when the lead is deleted). */
export function removeLeadMedia(leadId: string) {
  rmSync(join(root(), leadId), { recursive: true, force: true });
}

/** Serves the stored video with byte ranges (needed by Safari and for seeking). */
export function serveVideo(leadId: string, range: string | null, headers: Record<string, string>) {
  const o = pitchOptions(leadId);
  const base = join(root(), leadId);
  const path = resolve(base, o.videoFile);
  if (!o.videoFile || !path.startsWith(resolve(base) + sep) || !existsSync(path)) return undefined;
  const size = statSync(path).size;
  const type = o.videoFile.endsWith(".webm") ? "video/webm" : "video/mp4";
  const m = range?.match(/^bytes=(\d*)-(\d*)$/);
  let start = 0,
    end = size - 1,
    status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(Number(m[2]), size - 1);
    } else {
      start = Math.max(0, size - Number(m[2]));
    }
    if (start > end || start >= size)
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    status = 206;
  }
  const body = Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream;
  return new Response(body, {
    status,
    headers: {
      ...headers,
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}
