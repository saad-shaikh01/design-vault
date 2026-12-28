import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "../store";

export type PitchOptions = {
  leadId: string;
  pwHash: string;
  pwSalt: string;
  videoUrl: string;
  videoFile: string;
  videoName: string;
  videoSize: number;
};
type Row = {
  lead_id: string;
  pw_hash: string;
  pw_salt: string;
  video_url: string;
  video_file: string;
  video_name: string;
  video_size: number;
};
const empty = (leadId: string): PitchOptions => ({
  leadId,
  pwHash: "",
  pwSalt: "",
  videoUrl: "",
  videoFile: "",
  videoName: "",
  videoSize: 0,
});
export function pitchOptions(leadId: string): PitchOptions {
  const r = db()
    .prepare("SELECT * FROM pitch_options WHERE lead_id=?")
    .get(leadId) as Row | undefined;
  return r
    ? {
        leadId,
        pwHash: r.pw_hash,
        pwSalt: r.pw_salt,
        videoUrl: r.video_url,
        videoFile: r.video_file,
        videoName: r.video_name,
        videoSize: r.video_size,
      }
    : empty(leadId);
}
export function savePitchOptions(o: PitchOptions) {
  db()
    .prepare(
      `INSERT INTO pitch_options(lead_id,pw_hash,pw_salt,video_url,video_file,video_name,video_size,updated_at)
 VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(lead_id) DO UPDATE SET pw_hash=excluded.pw_hash,pw_salt=excluded.pw_salt,
 video_url=excluded.video_url,video_file=excluded.video_file,video_name=excluded.video_name,
 video_size=excluded.video_size,updated_at=excluded.updated_at`,
    )
    .run(
      o.leadId,
      o.pwHash,
      o.pwSalt,
      o.videoUrl,
      o.videoFile,
      o.videoName,
      o.videoSize,
      new Date().toISOString(),
    );
}

const hashOf = (password: string, salt: string) =>
  scryptSync(password, salt, 32).toString("hex");
export function setPassword(leadId: string, password: string) {
  const o = pitchOptions(leadId);
  if (!password) return savePitchOptions({ ...o, pwHash: "", pwSalt: "" });
  if (password.length < 6 || password.length > 100)
    throw Error("Use a password of 6 to 100 characters");
  const salt = randomBytes(16).toString("hex");
  savePitchOptions({ ...o, pwHash: hashOf(password, salt), pwSalt: salt });
}
export function checkPassword(o: PitchOptions, password: string) {
  if (!o.pwHash) return true;
  const a = Buffer.from(hashOf(password.slice(0, 200), o.pwSalt), "hex");
  const b = Buffer.from(o.pwHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

const key = () => {
  const k = process.env.STUDIO_PASSWORD;
  if (!k) throw Error("Studio is not configured");
  return "pitch-access:" + k;
};
const sign = (v: string) =>
  createHmac("sha256", key()).update(v).digest("hex").slice(0, 40);
/** Session value for a visitor who entered the right password. Changing the password invalidates it. */
export function accessValue(token: string, o: PitchOptions, hours = 12) {
  const exp = Date.now() + hours * 3600_000;
  const v = `${exp}.${o.pwHash.slice(0, 16)}`;
  return `${v}.${sign(token + "." + v)}`;
}
export function hasAccess(req: Request, token: string, o: PitchOptions) {
  if (!o.pwHash) return true;
  const cookie = req.headers.get("cookie") ?? "";
  const m = cookie.match(/(?:^|;\s*)pa=([0-9]+\.[a-f0-9]{16}\.[a-f0-9]{40})/);
  if (!m) return false;
  const [exp, fp, mac] = m[1].split(".");
  if (Number(exp) < Date.now() || fp !== o.pwHash.slice(0, 16)) return false;
  const want = Buffer.from(sign(`${token}.${exp}.${fp}`));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got);
}
export function accessCookie(token: string, value: string, secure: boolean) {
  return `pa=${value}; Path=/p/${token}; HttpOnly; SameSite=Strict; Max-Age=43200${secure ? "; Secure" : ""}`;
}

/** Failed password attempts per link: 5 per 10 minutes, in memory (a restart resets it). */
const attempts = new Map<string, number[]>();
export function attemptAllowed(token: string, now = Date.now()) {
  const recent = (attempts.get(token) ?? []).filter((t) => now - t < 600_000);
  attempts.set(token, recent);
  return recent.length < 5;
}
export function attemptFailed(token: string, now = Date.now()) {
  attempts.set(token, [...(attempts.get(token) ?? []), now]);
}
export function resetAttempts() {
  attempts.clear();
}
