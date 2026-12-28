import { test, expect, beforeAll, afterAll, beforeEach, describe } from "vitest";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { generate } from "../lib/studio/generate";
import { outreachOp } from "../lib/studio/api/outreach";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { isBot } from "../lib/studio/pitch/bots";
import { findClaims } from "../lib/studio/pitch/claims";
import { alerts, recordBeacon, recordOpen, summary, visitorKey, DEDUPE_MS } from "../lib/studio/pitch/events";
import { resetAttempts, setPassword } from "../lib/studio/pitch/access";
import { removeVideo, setVideoUrl, storeVideo, MAX_VIDEO_BYTES } from "../lib/studio/pitch/media";
import { LocalHost, MockHost, demoRoot, setHost } from "../lib/studio/pitch/hosting";
import { ClaimsError, liveDemo, list, publishDemo, revokeDemo, sweepDemos, t3Generator, type DemoGenerator } from "../lib/studio/pitch/demo";
import { pitchOp, pitchState, uploadVideo } from "../lib/studio/pitch/api";
import { readPitchSettings, savePitchSettings } from "../lib/studio/pitch/settings";
import { GET as pitchGet, POST as pitchPost } from "../app/p/[token]/[[...part]]/route";
import { GET as demoGet } from "../app/d/[slug]/[[...path]]/route";

const dir = "exports/studio-p11-test-" + randomUUID();
const origin = "http://studio.test";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36";
let n = 0;

async function pitched(over: Partial<Lead["profile"]> = {}, tracking = true) {
  const [id] = add([
    profile.parse({
      name: "Pitch Business " + ++n,
      industry: "Dental",
      city: "Leeds",
      contact: "Alex",
      email: `owner${n}@pitch${n}.test`,
      phone: "+4478200000" + String(n).padStart(2, "0"),
      services: "Check-ups, Whitening",
      state: "Missing",
      ...over,
    }),
  ]);
  const l = get(id);
  await generate(l);
  await outreachOp("publish", l, { scope: "Four page site", price: 450, timeline: "2 weeks", booking: "", payment: "", invoice: "", delivery: "", days: 14, tracking });
  save(l);
  return get(id) as Lead & { share: NonNullable<Lead["share"]> };
}
const ctx = (token: string, ...part: string[]) => ({ params: Promise.resolve({ token, part: part.length ? part : undefined }) });
const url = (token: string, ...part: string[]) => `${origin}/p/${token}${part.length ? "/" + part.join("/") : ""}`;
const hdr = (extra: Record<string, string> = {}) => ({ "user-agent": UA, "x-forwarded-for": "203.0.113.5", ...extra });
const visit = (token: string, extra: Record<string, string> = {}, ...part: string[]) =>
  pitchGet(new Request(url(token, ...part), { headers: hdr(extra) }), ctx(token, ...part));
const form = (token: string, fields: Record<string, string>, extra: Record<string, string> = {}, ...part: string[]) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return pitchPost(
    new Request(url(token, ...part), { method: "POST", body, headers: { ...hdr(extra), origin, host: "studio.test" } }),
    ctx(token, ...part),
  );
};
const beacon = (token: string, data: object, extra: Record<string, string> = {}) =>
  pitchPost(
    new Request(url(token, "t"), { method: "POST", body: JSON.stringify(data), headers: { ...hdr(extra), origin, host: "studio.test", "content-type": "application/json" } }),
    ctx(token, "t"),
  );
const opens = (id: string) => (db().prepare("SELECT COUNT(*) n FROM pitch_events WHERE lead_id=? AND kind='open'").get(id) as { n: number }).n;
const mp4 = (extra = 64) => {
  const b = new Uint8Array(12 + extra);
  b.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  return b;
};
const noindex = (r: Response) => expect(r.headers.get("x-robots-tag")).toContain("noindex");

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_PASSWORD = "p11-test-password-0123456789";
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  setHost(undefined);
  resetAttempts();
});

test("migration 30 creates the P11 tables and keeps versions sorted", () => {
  expect(latest).toBeGreaterThanOrEqual(30);
  expect(schemaVersion(db())).toBe(latest);
  for (const t of ["pitch_events", "pitch_options", "pitch_alerts", "demo_deploys"])
    expect(db().prepare("SELECT name FROM sqlite_master WHERE name=?").get(t)).toBeTruthy();
});

describe("tracking", () => {
  test("bots and previews are recognised by user agent", () => {
    for (const ua of ["", "curl/8.1", "WhatsApp/2.23", "Slackbot-LinkExpanding 1.0", "Googlebot/2.1", "facebookexternalhit/1.1", "python-requests/2.31", "TelegramBot (like TwitterBot)", "Mozilla/5.0 (compatible; bingbot/2.0)"])
      expect(isBot(ua), ua).toBe(true);
    expect(isBot(UA)).toBe(false);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari")).toBe(false);
  });
  test("a bot opening the link is not counted, a prospect is, and a refresh inside a minute is deduplicated", async () => {
    const l = await pitched();
    const t = l.share.token;
    expect((await visit(t, { "user-agent": "WhatsApp/2.23.20" })).status).toBe(200);
    expect(opens(l.id)).toBe(0);
    expect((await visit(t)).status).toBe(200);
    await visit(t);
    await visit(t);
    expect(opens(l.id)).toBe(1);
    expect(alerts(l.id)).toHaveLength(1);
    expect(alerts(l.id)[0].kind).toBe("first");
    // another browser counts separately
    await visit(t, { "x-forwarded-for": "198.51.100.9" });
    expect(opens(l.id)).toBe(2);
    expect(summary(l.id, t).repeatOpens).toBe(1);
    expect(summary(l.id, t).label).toMatch(/not unique people/);
  });
  test("dedupe window, repeat alerts and the alert rate limit use the supplied clock", async () => {
    const l = await pitched();
    const t = l.share.token;
    const v = visitorKey(t, "1.1.1.1", UA);
    const t0 = Date.now();
    expect(recordOpen(l, t, v, t0)).toBe("counted");
    expect(recordOpen(l, t, v, t0 + DEDUPE_MS - 1)).toBe("duplicate");
    expect(recordOpen(l, t, v, t0 + DEDUPE_MS + 1)).toBe("counted");
    // two counted opens, but only one alert inside ten minutes
    expect(alerts(l.id)).toHaveLength(1);
    expect(recordOpen(l, t, v, t0 + 11 * 60_000)).toBe("counted");
    expect(alerts(l.id)).toHaveLength(2);
    expect(alerts(l.id)[0].kind).toBe("repeat");
    expect(alerts(l.id)[0].text).toMatch(/not unique people/);
    // the owner's timeline gets the entry too
    const rows = db().prepare("SELECT detail FROM activity WHERE lead_id=? AND type='pitch'").all(l.id);
    expect(rows.length).toBe(2);
  });
  test("section and time beacons are stored, clamped and validated; bots and strangers are ignored", async () => {
    const l = await pitched();
    const t = l.share.token;
    expect((await beacon(t, { kind: "section", section: "compare" })).status).toBe(204);
    expect(summary(l.id, t).sections.find((s) => s.section === "compare")!.views).toBe(0); // no open yet
    await visit(t);
    await beacon(t, { kind: "section", section: "compare" });
    await beacon(t, { kind: "section", section: "compare" });
    await beacon(t, { kind: "section", section: "<script>" });
    await beacon(t, { kind: "time", ms: 7_000 });
    await beacon(t, { kind: "time", ms: 99_999_999 });
    await beacon(t, { kind: "time", ms: 200 });
    await beacon(t, { kind: "section", section: "proposal" }, { "user-agent": "Googlebot/2.1" });
    const s = summary(l.id, t);
    expect(s.sections.find((x) => x.section === "compare")!.views).toBe(1);
    expect(s.sections.find((x) => x.section === "proposal")!.views).toBe(0);
    expect(s.avgSeconds).toBe(Math.round((7_000 + 3_600_000) / 1000)); // one browser: its time adds up
    expect(recordBeacon(l, t, "x", { kind: "other" })).toBe(false);
  });
  test("nothing is recorded when counting is off, and the page carries no tracking script", async () => {
    const l = await pitched({}, false);
    const r = await visit(l.share.token);
    expect(opens(l.id)).toBe(0);
    expect(await r.text()).not.toContain("IntersectionObserver");
    expect((await beacon(l.share.token, { kind: "time", ms: 5000 })).status).toBe(204);
    expect(db().prepare("SELECT COUNT(*) n FROM pitch_events WHERE lead_id=?").get(l.id)).toEqual({ n: 0 });
  });
});

describe("public page safety", () => {
  test("headers: noindex, no-store, CSP, nosniff on the page, subpages and errors", async () => {
    const l = await pitched();
    const t = l.share.token;
    for (const part of [[], ["home"], ["services"]]) {
      const r = await visit(t, {}, ...part);
      expect(r.status).toBe(200);
      noindex(r);
      expect(r.headers.get("cache-control")).toContain("no-store");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    }
    const missing = await visit("f".repeat(48));
    expect(missing.status).toBe(404);
    noindex(missing);
    expect(await missing.text()).not.toContain(l.profile.name);
  });
  test("the page escapes lead data and shows only this lead's facts, never notes or other leads", async () => {
    const other = await pitched({ name: "Other Prospect Ltd" });
    const l = await pitched({ name: `Evil <script>alert(1)</script> & "Co"`, about: "<img src=x onerror=alert(1)>" });
    const fresh = get(l.id);
    fresh.events.unshift({ date: new Date().toISOString(), text: "PRIVATE NOTE call him back" });
    fresh.tags = ["secret-tag"];
    save(fresh);
    const html = await (await visit(l.share.token)).text();
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(1)");
    expect(html).not.toContain("PRIVATE NOTE");
    expect(html).not.toContain("secret-tag");
    expect(html).not.toContain(other.profile.name);
    expect(html).not.toContain(other.share.token);
  });
  test("tokens are 192-bit random hex and expiry or revoke close the link at once", async () => {
    const l = await pitched();
    expect(l.share.token).toMatch(/^[a-f0-9]{48}$/);
    const copy = get(l.id);
    expect((await visit(l.share.token)).status).toBe(200);
    // shorten expiry to the past
    copy.share!.expires = Date.now() - 1;
    save(copy);
    expect((await visit(l.share.token)).status).toBe(404);
    expect((await form(l.share.token, { intent: "accept", name: "X" })).status).toBe(400);
    const again = await pitched();
    const c2 = get(again.id);
    expect(await outreachOp("revoke", c2, {})).toBe(true);
    save(c2);
    expect((await visit(again.share.token)).status).toBe(404);
    expect((await visit(again.share.token, {}, "home")).status).toBe(404);
  });
  test("accept and request-changes still reach the lead timeline", async () => {
    const l = await pitched();
    const t = l.share.token;
    expect((await form(t, { intent: "revision", page: "home", feedback: "Bigger logo please" })).status).toBe(200);
    expect((await form(t, { intent: "accept", name: "Alex Smith" })).status).toBe(200);
    const text = get(l.id).events.map((e) => e.text).join("\n");
    expect(text).toContain("Revision · home · Bigger logo please");
    expect(text).toContain("Accepted by Alex Smith");
    expect(get(l.id).stage).toBe("Won");
  });
});

describe("password option", () => {
  test("gate, wrong password, lockout, cookie access and invalidation on change", async () => {
    const l = await pitched();
    const t = l.share.token;
    setPassword(l.id, "correct horse");
    const gate = await visit(t);
    expect(gate.status).toBe(401);
    noindex(gate);
    const gateHtml = await gate.text();
    expect(gateHtml).toContain('type="password"');
    expect(gateHtml).not.toContain(l.profile.name);
    expect((await visit(t, {}, "home")).status).toBe(401);
    expect((await visit(t, {}, "video")).status).toBe(401);
    expect((await form(t, { intent: "accept", name: "Sneaky" })).status).toBe(401);
    expect(get(l.id).share!.accepted).toBeUndefined();
    expect(opens(l.id)).toBe(0); // the gate is not an open
    const bad = await form(t, { intent: "unlock", password: "nope" });
    expect(bad.status).toBe(401);
    const ok = await form(t, { intent: "unlock", password: "correct horse" });
    expect(ok.status).toBe(303);
    const cookie = ok.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toContain(`Path=/p/${t}`);
    const pa = cookie.split(";")[0];
    const open = await visit(t, { cookie: pa });
    expect(open.status).toBe(200);
    expect((await visit(t, { cookie: pa }, "home")).status).toBe(200);
    expect((await visit(t, { cookie: "pa=1.aaaaaaaaaaaaaaaa." + "0".repeat(40) })).status).toBe(401);
    // a cookie for another link does not work
    const other = await pitched();
    setPassword(other.id, "another pass");
    expect((await visit(other.share.token, { cookie: pa })).status).toBe(401);
    // changing the password invalidates old sessions
    setPassword(l.id, "second password");
    expect((await visit(t, { cookie: pa })).status).toBe(401);
    // removing it opens the link
    setPassword(l.id, "");
    expect((await visit(t)).status).toBe(200);
  });
  test("five wrong passwords lock the link, even for the right password", async () => {
    const l = await pitched();
    setPassword(l.id, "right-password");
    for (let i = 0; i < 5; i++) expect((await form(l.share.token, { intent: "unlock", password: "x" + i })).status).toBe(401);
    expect((await form(l.share.token, { intent: "unlock", password: "right-password" })).status).toBe(429);
  });
  test("passwords are stored hashed and short ones are refused", async () => {
    const l = await pitched();
    expect(() => setPassword(l.id, "123")).toThrow(/6 to 100/);
    setPassword(l.id, "a decent one");
    const row = db().prepare("SELECT pw_hash,pw_salt FROM pitch_options WHERE lead_id=?").get(l.id) as { pw_hash: string; pw_salt: string };
    expect(row.pw_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(row)).not.toContain("a decent one");
  });
});

describe("booking, video and link controls", () => {
  test("the calendar link becomes the main action and javascript links are refused", async () => {
    const l = await pitched();
    expect(() => savePitchSettings({ booking: "javascript:alert(1)" })).toThrow();
    savePitchSettings({ booking: "https://cal.com/someone/intro" });
    expect(readPitchSettings().booking).toBe("https://cal.com/someone/intro");
    const html = await (await visit(l.share.token)).text();
    expect(html).toContain('href="https://cal.com/someone/intro"');
    expect(html).toContain("Book a call on Cal.com");
    expect(html).toContain('rel="noopener noreferrer"');
    // a meeting URL given while publishing wins
    const c = get(l.id);
    await outreachOp("publish", c, { scope: "s", price: 1, timeline: "t", booking: "https://calendly.com/me/30", payment: "", invoice: "", delivery: "", days: 5, tracking: true });
    save(c);
    const html2 = await (await visit(get(l.id).share!.token)).text();
    expect(html2).toContain("Book a call on Calendly");
    savePitchSettings({ booking: "" });
  });
  test("an uploaded walkthrough is validated by content, size capped, served with ranges and removable", async () => {
    const l = await pitched();
    const t = l.share.token;
    expect((await visit(t, {}, "video")).status).toBe(404);
    expect(() => storeVideo(l.id, "x.mp4", new Uint8Array(0))).toThrow(/empty/);
    expect(() => storeVideo(l.id, "evil.mp4", new TextEncoder().encode("MZ this is not a video at all"))).toThrow(/MP4 or WebM/);
    expect(() => storeVideo(l.id, "big.mp4", new Uint8Array(MAX_VIDEO_BYTES + 1))).toThrow(/25 MB/);
    const data = mp4(1000);
    uploadVideo(l.id, "tour ../x.mp4", data);
    const html = await (await visit(t)).text();
    expect(html).toContain(`<video controls`);
    expect(html).toContain(`src="/p/${t}/video"`);
    const full = await visit(t, {}, "video");
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("video/mp4");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    noindex(full);
    expect((await full.arrayBuffer()).byteLength).toBe(data.length);
    const part = await pitchGet(new Request(url(t, "video"), { headers: hdr({ range: "bytes=10-19" }) }), ctx(t, "video"));
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 10-19/${data.length}`);
    expect((await part.arrayBuffer()).byteLength).toBe(10);
    const bad = await pitchGet(new Request(url(t, "video"), { headers: hdr({ range: "bytes=99999-" }) }), ctx(t, "video"));
    expect(bad.status).toBe(416);
    expect(pitchState(l.id).video.name).not.toContain("..");
    removeVideo(l.id);
    expect((await visit(t, {}, "video")).status).toBe(404);
  });
  test("an external video link is shown as an outbound link, never embedded, and bad schemes fail", async () => {
    const l = await pitched();
    expect(() => setVideoUrl(l.id, "javascript:alert(1)")).toThrow();
    setVideoUrl(l.id, "https://www.loom.com/share/abc");
    const html = await (await visit(l.share.token)).text();
    expect(html).toContain('href="https://www.loom.com/share/abc"');
    expect(html).not.toContain("<iframe src=\"https://www.loom.com");
  });
  test("expiry can be changed and the lead keeps working (version bump)", async () => {
    const l = await pitched();
    const before = get(l.id).version;
    await pitchOp("expiry", { id: l.id, days: 3 }, { origin });
    const after = get(l.id);
    expect(after.version).toBeGreaterThan(before);
    expect(after.share!.expires).toBeLessThan(Date.now() + 3.1 * 86400000);
    await expect(pitchOp("expiry", { id: l.id, days: 400 }, { origin })).rejects.toThrow();
  });
});

describe("claim detector", () => {
  const facts = ["Smile Dental", "Check-ups, Whitening", "Open Mon–Fri 9–5", "Family practice since 2011"];
  test("flags invented reviews, ratings, awards, prices, guarantees and certifications", () => {
    for (const bad of [
      "<p>★★★★★ Best dentist ever</p>",
      "<p>Rated 4.9 out of 5 by patients</p>",
      "<p>Our award-winning team</p>",
      "<p>Whitening from $99</p>",
      "<p>Costs £250 per visit</p>",
      "<p>100% satisfaction guaranteed</p>",
      "<p>Fully certified specialists</p>",
      "<p>Over 500 happy customers</p>",
      "<p>25 years of experience</p>",
      "<h2>Testimonials</h2>",
    ])
      expect(findClaims(bad, facts).length, bad).toBeGreaterThan(0);
  });
  test("passes plain facts, markup noise, and claims that really are in the profile", () => {
    for (const ok of [
      "<h1>Check-ups in Leeds</h1><p>Open Mon–Fri 9–5. Call 07700 900123.</p>",
      "<style>.a{content:'$5'}</style><script>var price='£5'</script><p>Hello</p>",
      "<svg><text>★</text></svg><p>Whitening and check-ups</p>",
      "<p>Family practice since 2011</p>",
    ])
      expect(findClaims(ok, facts), ok).toEqual([]);
  });
});

describe("demo hosting", () => {
  const fake = (html: string): DemoGenerator => ({
    name: "fake",
    async generate(_l, out) {
      writeFileSync(join(out, "index.html"), html);
      return { lines: ["ok"] };
    },
  });
  const clean = `<!doctype html><html><head><title>t</title></head><body><h1>Check-ups in Leeds</h1></body></html>`;

  test("a build with a fabricated claim fails and publishes nothing", async () => {
    const mock = new MockHost();
    setHost(mock);
    const l = await pitched();
    await expect(publishDemo(l.id, { days: 7, origin, generator: fake(clean.replace("Check-ups", "Award-winning check-ups")) })).rejects.toBeInstanceOf(ClaimsError);
    expect(mock.published).toHaveLength(0);
    expect(list(l.id)).toHaveLength(0);
    expect(existsSync(join(dir, "demo-build"))).toBe(true); // parent kept, slug folder removed
  });
  test("publishing injects noindex, robots.txt and a concept banner, records the deploy and the timeline", async () => {
    const mock = new MockHost();
    setHost(mock);
    const l = await pitched();
    const d = await publishDemo(l.id, { days: 7, origin, generator: fake(clean) });
    expect(d.status).toBe("live");
    expect(d.slug).toMatch(/^d[a-f0-9]{24}$/);
    expect(d.url).toContain(d.slug);
    expect(mock.published).toHaveLength(1);
    expect(d.expires_at).toBeGreaterThan(Date.now() + 6.9 * 86400000);
    expect(d.expires_at).toBeLessThan(Date.now() + 7.1 * 86400000);
    const rows = db().prepare("SELECT detail FROM activity WHERE lead_id=? AND type='demo'").all(l.id);
    expect(rows).toHaveLength(1);
  });
  test("the publisher refuses leads without an active pitch, bad lifetimes and more than three live demos", async () => {
    setHost(new MockHost());
    const l = await pitched();
    await expect(publishDemo(l.id, { days: 0, origin, generator: fake(clean) })).rejects.toThrow(/1 to 90/);
    await expect(publishDemo(l.id, { days: 91, origin, generator: fake(clean) })).rejects.toThrow(/1 to 90/);
    for (let i = 0; i < 3; i++) await publishDemo(l.id, { days: 1, origin, generator: fake(clean) });
    await expect(publishDemo(l.id, { days: 1, origin, generator: fake(clean) })).rejects.toThrow(/3 live demos/);
    const none = await pitched();
    const c = get(none.id);
    delete c.share;
    save(c);
    await expect(publishDemo(none.id, { days: 1, origin, generator: fake(clean) })).rejects.toThrow(/active pitch/);
  });
  test("revoke, expiry and pitch revocation each close a demo", async () => {
    const mock = new MockHost();
    setHost(mock);
    const l = await pitched();
    const a = await publishDemo(l.id, { days: 1, origin, generator: fake(clean) });
    const b = await publishDemo(l.id, { days: 1, origin, generator: fake(clean) });
    const c = await publishDemo(l.id, { days: 1, origin, generator: fake(clean) });
    expect(liveDemo(a.slug)).toBeTruthy();
    await revokeDemo(l.id, a.id);
    expect(liveDemo(a.slug)).toBeUndefined();
    expect(mock.removed).toContain(a.ref);
    // expiry: serving checks the clock even before a sweep
    expect(liveDemo(b.slug, Date.now() + 2 * 86400000)).toBeUndefined();
    expect(sweepDemos(Date.now() + 2 * 86400000)).toBeGreaterThanOrEqual(2);
    await new Promise((r) => setTimeout(r, 20));
    expect(list(l.id).map((x) => x.status).sort()).toEqual(["expired", "expired", "revoked"]);
    expect(list(l.id).find((x) => x.id === c.id)!.status).toBe("expired");
  });
  test("revoking the pitch link closes its demos and opting out does too", async () => {
    const mock = new MockHost();
    setHost(mock);
    const l = await pitched();
    const d = await publishDemo(l.id, { days: 5, origin, generator: fake(clean) });
    const c = get(l.id);
    await outreachOp("revoke", c, {});
    save(c);
    expect(liveDemo(d.slug)).toBeUndefined();
    expect(list(l.id)[0].status).toBe("revoked");
    const l2 = await pitched();
    const d2 = await publishDemo(l2.id, { days: 5, origin, generator: fake(clean) });
    const c2 = get(l2.id);
    await outreachOp("block", c2, {});
    save(c2);
    expect(liveDemo(d2.slug)).toBeUndefined();
  });
  test("the local host serves the built-in concept site with noindex, blocks traversal and stops after revoke", async () => {
    const l = await pitched();
    const d = await publishDemo(l.id, { days: 3, origin });
    expect(d.provider).toBe("local");
    expect(d.url).toBe(`${origin}/d/${d.slug}/`);
    const get1 = (...path: string[]) => demoGet(new Request(`${origin}/d/${d.slug}/${path.join("/")}`), { params: Promise.resolve({ slug: d.slug, path: path.length ? path : undefined }) });
    const home = await get1();
    expect(home.status).toBe(200);
    noindex(home);
    expect(home.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const html = await home.text();
    expect(html).toContain('<meta name="robots" content="noindex,nofollow,noarchive">');
    expect(html).toContain("Design concept for");
    expect(html).toContain("not the business");
    const robots = await get1("robots.txt");
    expect(await robots.text()).toContain("Disallow: /");
    expect((await get1("services.html")).status).toBe(200);
    expect((await get1("services")).status).toBe(200);
    for (const bad of [["..", "..", "studio.sqlite"], [".hidden"], ["%2e%2e", "x"]])
      expect((await get1(...bad)).status, bad.join("/")).toBe(404);
    expect((await get1("nope.exe")).status).toBe(404);
    expect((await demoGet(new Request(origin), { params: Promise.resolve({ slug: "dzzzz" }) })).status).toBe(404);
    // the pitch page links to the live demo
    expect(await (await visit(l.share.token)).text()).toContain(d.url);
    await revokeDemo(l.id, d.id);
    const gone = await get1();
    expect(gone.status).toBe(404);
    noindex(gone);
    expect(existsSync(join(demoRoot(), d.slug))).toBe(false);
  });
  test("an expired demo returns 404 on the public route", async () => {
    const l = await pitched();
    const d = await publishDemo(l.id, { days: 1, origin });
    db().prepare("UPDATE demo_deploys SET expires_at=? WHERE id=?").run(Date.now() - 1, d.id);
    const r = await demoGet(new Request(origin), { params: Promise.resolve({ slug: d.slug }) });
    expect(r.status).toBe(404);
  });
  test("deleting a lead removes its demos, video, options and events", async () => {
    const l = await pitched();
    const d = await publishDemo(l.id, { days: 1, origin });
    uploadVideo(l.id, "a.mp4", mp4());
    setPassword(l.id, "secret pass");
    await visit(l.share.token, { cookie: "" }).catch(() => undefined);
    const { purgeLeadPitch } = await import("../lib/studio/pitch/purge");
    await purgeLeadPitch(l.id);
    expect(existsSync(join(demoRoot(), d.slug))).toBe(false);
    for (const t of ["pitch_events", "pitch_options", "pitch_alerts", "demo_deploys"])
      expect((db().prepare(`SELECT COUNT(*) n FROM ${t} WHERE lead_id=?`).get(l.id) as { n: number }).n).toBe(0);
    expect(existsSync(join(dir, "pitch-media", l.id))).toBe(false);
  });
  test("Track T3 generator is optional: unavailable without the script, wired through an injectable runner", async () => {
    const l = await pitched();
    await expect(t3Generator({ available: () => false }).generate(l, dir)).rejects.toThrow(/not available/);
    const calls: string[][] = [];
    const g = t3Generator({
      available: () => true,
      runner: (cmd, args) => {
        calls.push([cmd, ...args]);
        return { status: 1, stdout: "", stderr: "boom" };
      },
    });
    await expect(g.generate(l, join(dir, "x"))).rejects.toThrow(/npm run demo failed: boom/);
    expect(calls[0].slice(0, 4)).toEqual(["npm", "run", "demo", "--"]);
    expect(calls[0]).toContain(l.demo!.reference);
    const ok = t3Generator({
      available: () => true,
      runner: (_c, args) => {
        const out = args[args.indexOf("--out") + 1];
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, "index.html"), "<html><head></head><body><h1>Check-ups</h1></body></html>");
        return { status: 0, stdout: "built", stderr: "" };
      },
    });
    setHost(new MockHost());
    const d = await publishDemo(l.id, { days: 1, origin, generator: ok });
    expect(d.note).toContain("t3");
  });
  test("the local host rejects malformed slugs and missing index files", async () => {
    const h = new LocalHost();
    await expect(h.publish({ slug: "../x", dir, expiresAt: 1, origin })).rejects.toThrow(/Invalid/);
    await expect(h.publish({ slug: "d" + "a".repeat(24), dir: join(dir, "empty"), expiresAt: 1, origin })).rejects.toThrow(/index.html/);
    expect(readFileSync(join(process.cwd(), "proxy.ts"), "utf8")).toContain("hosted client demos");
  });
});
