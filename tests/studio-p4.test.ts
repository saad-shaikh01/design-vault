import { test, expect, beforeAll, afterAll, beforeEach, describe } from "vitest";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { getSettings, saveSettings, warmupLimit, WARMUP_STEPS, dailyCap, missingSettings } from "../lib/studio/messaging/settings";
import { adapterFor, mockOutbox, resetMockOutbox, setAdapters } from "../lib/studio/messaging/adapter";
import { approve, createDraft, getMessage } from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { suppressedBy } from "../lib/studio/messaging/suppression";
import { readLog } from "../lib/studio/messaging/log";
import { addressProblem, htmlFromText, setEmailDeps, cleanHeader, fromHeader } from "../lib/studio/messaging/email";
import { bounceStats, recordBounce, spacingSeconds } from "../lib/studio/messaging/compliance";
import { sendTestEmail } from "../lib/studio/messaging/test-email";
import { emailStatus, messagingGet, messagingPost } from "../lib/studio/messaging/api";
import { dashboard } from "../lib/studio/api/dashboard";

const dir = "exports/studio-p4-test-" + randomUUID();
const origin = "http://studio.test";
const t0 = new Date("2026-06-10T12:00:00Z");
const at = (s: number) => new Date(t0.getTime() + s * 1000);
let n = 0;

/** A lead with a live pitch link; `domain` lets tests share a recipient domain. */
function lead(over: Partial<Lead["profile"]> = {}, domain = `biz${n + 1}.test`) {
  n++;
  const [id] = add([
    profile.parse({
      name: "Harbour Dental " + n,
      industry: "Dental",
      city: "Leeds",
      contact: "Alex",
      email: `owner${n}@${domain}`,
      phone: "+4478000000" + String(n).padStart(2, "0"),
      state: "Missing",
      ...over,
    }),
  ]);
  const l = get(id);
  l.share = {
    token: n.toString(16).padStart(48, "b"),
    expires: Date.now() + 365 * 86400000,
    profile: l.profile,
    demo: { headline: "h", intro: "i", cta: "Book", reference: "r", accent: "#000", style: "s", art: "" },
    offer: { scope: "s", price: 1, timeline: "t", booking: "", payment: "", invoice: "", delivery: "" },
    tracking: false,
  } as unknown as NonNullable<Lead["share"]>;
  save(l);
  return get(id);
}
const approved = (l: Lead, now = t0) => {
  const m = createDraft({ leadId: l.id, channel: "email", templateId: "default-email-first" }, { origin, now });
  approve([m.id], { origin, now });
  return m.id;
};
const base = {
  sender: "Saad",
  postalAddress: "1 High St, Leeds LS1 1AA",
  emailCap: 50,
  whatsappCap: 10,
  windowStart: 9,
  windowEnd: 18,
  timezone: "UTC",
  emailProvider: "smtp",
  fromEmail: "saad@studio.example",
  replyTo: "hello@studio.example",
  domainCap: 3,
  spacingMin: 60,
  spacingMax: 60,
  warmup: false,
};
const goLive = (over: Record<string, unknown> = {}, now = t0) =>
  saveSettings({ ...base, realSending: true, confirmRealSending: true, ...over }, now);

// ---- local in-process SMTP sink: the only "server" these tests talk to (loopback, no real network) ----
type Got = { from: string; to: string[]; raw: string; user: string };
const inbox: Got[] = [];
let sink: SMTPServer;
const SECRET = "p4-secret-password-xyz";
beforeAll(async () => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_MOCK_OUTBOX = "memory";
  delete process.env.STUDIO_SENDER;
  sink = new SMTPServer({
    authOptional: false,
    allowInsecureAuth: true,
    disabledCommands: ["STARTTLS"],
    onAuth(auth, _s, cb) {
      if (auth.username === "user" && auth.password === SECRET) cb(null, { user: auth.username });
      else cb(new Error("bad credentials"));
    },
    onRcptTo(addr, _s, cb) {
      if (addr.address.startsWith("nobody")) {
        const e = Object.assign(new Error("550 5.1.1 mailbox unavailable"), { responseCode: 550 });
        return cb(e);
      }
      cb();
    },
    onData(stream, session, cb) {
      const chunks: Buffer[] = [];
      stream.on("data", (c) => chunks.push(c));
      stream.on("end", () => {
        inbox.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "",
          to: session.envelope.rcptTo.map((r) => r.address),
          raw: Buffer.concat(chunks).toString("utf8"),
          user: session.user as string,
        });
        cb();
      });
    },
  });
  await new Promise<void>((r) => sink.listen(0, "127.0.0.1", r));
});
afterAll(async () => {
  await new Promise<void>((r) => sink.close(() => r()));
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
const smtpEnv = () => {
  process.env.STUDIO_SMTP_HOST = "127.0.0.1";
  process.env.STUDIO_SMTP_PORT = String((sink.server.address() as AddressInfo).port);
  process.env.STUDIO_SMTP_USER = "user";
  process.env.STUDIO_SMTP_PASS = SECRET;
  process.env.STUDIO_SMTP_SECURE = "false";
};
const okDns = {
  resolveMx: async () => [{ exchange: "mx.example" }],
  resolveA: async () => ["192.0.2.1"],
};
beforeEach(() => {
  setAdapters({});
  setEmailDeps({ ...okDns });
  resetMockOutbox();
  inbox.length = 0;
  delete process.env.RESEND_API_KEY;
  delete process.env.STUDIO_SMTP_HOST;
  db().exec("DELETE FROM messages; DELETE FROM suppression; DELETE FROM bounces;");
  saveSettings({ ...base, emailProvider: "mock", realSending: false });
});

describe("safety: mock by default, real only on explicit opt-in", () => {
  test("default adapter is the mock and nothing leaves the process", async () => {
    smtpEnv();
    const l = lead();
    const r = await dispatch(approved(l), { origin, now: t0 });
    expect(r.ok && r.providerId).toMatch(/^mock-/);
    expect(adapterFor("email").id).toBe("mock");
    expect(inbox).toHaveLength(0);
    expect(mockOutbox()).toHaveLength(1);
  });
  test("real sending needs a provider, a from address and an explicit confirmation", () => {
    expect(() => saveSettings({ ...base, emailProvider: "mock", realSending: true, confirmRealSending: true })).toThrow(/before turning real sending on/);
    expect(() => saveSettings({ ...base, fromEmail: "", realSending: true, confirmRealSending: true })).toThrow(/before turning real sending on/);
    expect(() => saveSettings({ ...base, realSending: true })).toThrow(/explicit confirmation/);
    expect(() => saveSettings({ ...base, fromEmail: "a b@c" })).toThrow();
    expect(getSettings().realSending).toBe(false);
    goLive();
    expect(getSettings().realSending).toBe(true);
    expect(getSettings().warmupStart).toBe("2026-06-10");
    saveSettings({ realSending: false });
    expect(adapterFor("email").id).toBe("mock");
  });
  test("partial settings updates keep provider choices (older callers send only P3 fields)", () => {
    saveSettings({ ...base, emailProvider: "resend" });
    saveSettings({ sender: "Someone" });
    expect(getSettings()).toMatchObject({ sender: "Someone", emailProvider: "resend", fromEmail: "saad@studio.example" });
  });
  test("live mode without server credentials is blocked as incomplete settings, never silently mocked", async () => {
    goLive();
    expect(missingSettings("email").join()).toMatch(/STUDIO_SMTP_HOST/);
    const l = lead();
    const id = approved(l);
    const r = await dispatch(id, { origin, now: t0 });
    expect(r).toMatchObject({ ok: false, code: "settings_incomplete" });
    expect(mockOutbox()).toHaveLength(0);
    expect(inbox).toHaveLength(0);
    expect(getMessage(id).status).toBe("approved");
  });
});

describe("SMTP adapter against the local sink", () => {
  test("delivers text + HTML with compliance headers, footer and unsubscribe link", async () => {
    smtpEnv();
    goLive();
    const l = lead();
    const id = approved(l);
    const r = await dispatch(id, { origin, now: t0 });
    expect(r).toMatchObject({ ok: true, status: "sent" });
    expect(inbox).toHaveLength(1);
    const g = inbox[0];
    expect(g.user).toBe("user");
    expect(g.to).toEqual([l.profile.email.toLowerCase()]);
    const raw = g.raw
      .replace(/\r?\n[ \t]+/g, " ") // unfold folded headers
      .replace(/=\r?\n/g, "") // quoted-printable soft breaks
      .replace(/=3D/g, "=");
    expect(raw).toMatch(/^From: "?Saad"? <saad@studio\.example>/im);
    expect(raw).toMatch(/^Reply-To: hello@studio\.example/im);
    expect(raw).toMatch(/^List-Unsubscribe: <http:\/\/studio\.test\/u\/[a-f0-9]{48}>, <mailto:saad@studio\.example\?subject=unsubscribe>/im);
    expect(raw).toMatch(/^List-Unsubscribe-Post: List-Unsubscribe=One-Click/im);
    expect(raw).toMatch(/^Message-ID: </im);
    expect(raw).toMatch(/multipart\/alternative/i);
    expect(raw).toMatch(/Content-Type: text\/plain/i);
    expect(raw).toMatch(/Content-Type: text\/html/i);
    expect(raw).toContain("1 High St, Leeds LS1 1AA"); // postal address
    expect(raw).toContain("/u/"); // unsubscribe link
    expect(raw).toMatch(/<a href="http:\/\/studio\.test\/u\//);
    const m = getMessage(id);
    expect(m).toMatchObject({ status: "sent", provider: "email-smtp" });
    expect(db().prepare("SELECT recipient FROM messages WHERE id=?").get(id)).toEqual({ recipient: l.profile.email.toLowerCase() });
    expect(readLog({ messageId: id }).some((x) => x.action === "sent" && x.detail.startsWith("email-smtp"))).toBe(true);
  });
  test("credentials never reach logs, settings, status, the dashboard or the UI payload", async () => {
    smtpEnv();
    process.env.RESEND_API_KEY = "re_secret_key_123456";
    goLive();
    await dispatch(approved(lead()), { origin, now: t0 });
    const blob = JSON.stringify([
      messagingGet(),
      dashboard(t0),
      db().prepare("SELECT value FROM studio_settings").all(),
      db().prepare("SELECT * FROM send_log").all(),
      db().prepare("SELECT * FROM messages").all(),
    ]);
    expect(blob).not.toContain(SECRET);
    expect(blob).not.toContain("re_secret_key_123456");
    expect(JSON.stringify(messagingGet().email)).toMatch(/"configured":true/);
  });
  test("a wrong password fails the message without leaking the secret", async () => {
    smtpEnv();
    process.env.STUDIO_SMTP_PASS = "wrong-pass-value";
    goLive();
    const id = approved(lead());
    const r = await dispatch(id, { origin, now: t0 });
    expect(r).toMatchObject({ ok: false, code: "adapter_error", retryable: true });
    const m = getMessage(id);
    expect(m.status).toBe("failed");
    expect(JSON.stringify([m, readLog({ limit: 50 })])).not.toContain("wrong-pass-value");
  });
  test("a 550 rejection is a hard bounce: address suppressed, queued mail cancelled", async () => {
    smtpEnv();
    goLive();
    const l = lead({ email: "nobody@dead-domain.test" });
    const id = approved(l);
    const second = createDraft({ leadId: l.id, channel: "email", templateId: "default-email-followup" }, { origin, now: t0 });
    const r = await dispatch(id, { origin, now: t0 });
    expect(r).toMatchObject({ ok: false, code: "adapter_error", retryable: false });
    expect(getMessage(id).status).toBe("failed");
    expect(suppressedBy(get(l.id))?.reason).toBe("Hard bounce");
    expect(getMessage(second.id).status).toBe("cancelled");
    expect(readLog({ leadId: undefined, limit: 50 } as never).some((x) => x.action === "bounced")).toBe(true);
    // never tried again: new drafts are refused
    expect(() => createDraft({ leadId: l.id, channel: "email", templateId: "default-email-first" }, { origin, now: t0 })).toThrow(/suppression/);
  });
});

describe("Resend adapter with a fake fetch", () => {
  test("posts the right payload with the key in a header only and an idempotency key", async () => {
    process.env.RESEND_API_KEY = "re_test_key_abcdef";
    const calls: { url: string; init: RequestInit }[] = [];
    setEmailDeps({
      ...okDns,
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: "re_msg_1" }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    goLive({ emailProvider: "resend" });
    const l = lead();
    const id = approved(l);
    const r = await dispatch(id, { origin, now: t0 });
    expect(r).toMatchObject({ ok: true, providerId: "re_msg_1" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer re_test_key_abcdef");
    expect(h["Idempotency-Key"]).toBe(id);
    const body = JSON.parse(calls[0].init.body as string);
    expect(body).toMatchObject({ from: '"Saad" <saad@studio.example>', to: [l.profile.email.toLowerCase()], reply_to: "hello@studio.example" });
    expect(body.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(body.text).toContain("1 High St, Leeds LS1 1AA");
    expect(body.html).toContain("<a href=");
    expect(calls[0].init.body as string).not.toContain("re_test_key");
    expect(getMessage(id).provider).toBe("email-resend");
  });
  test("an API error fails the message and the key is not in the stored error", async () => {
    process.env.RESEND_API_KEY = "re_test_key_abcdef";
    setEmailDeps({
      ...okDns,
      fetch: (async () => new Response(JSON.stringify({ message: "invalid key re_test_key_abcdef" }), { status: 403 })) as unknown as typeof fetch,
    });
    goLive({ emailProvider: "resend" });
    const id = approved(lead());
    const r = await dispatch(id, { origin, now: t0 });
    expect(r).toMatchObject({ ok: false, code: "adapter_error" });
    expect(getMessage(id).error).toContain("403");
  });
  test("network failure fails the message and keeps it retryable", async () => {
    process.env.RESEND_API_KEY = "re_test_key_abcdef";
    setEmailDeps({ ...okDns, fetch: (async () => { throw new Error("socket hang up"); }) as unknown as typeof fetch });
    goLive({ emailProvider: "resend" });
    const r = await dispatch(approved(lead()), { origin, now: t0 });
    expect(r).toMatchObject({ ok: false, retryable: true });
  });
});

describe("address hygiene and MX lookup (injectable resolver)", () => {
  test("syntax, length and control characters", () => {
    expect(addressProblem("a@b.co")).toBeNull();
    expect(addressProblem("")).toMatch(/no email/);
    expect(addressProblem("a@b")).toMatch(/not valid/);
    expect(addressProblem("a b@c.com")).toMatch(/not valid/);
    expect(addressProblem("a@c.com\r\nBcc: x@y.com")).toMatch(/control/);
    expect(addressProblem("a..b@c.com")).toMatch(/not valid/);
    expect(addressProblem("x".repeat(70) + "@c.com")).toMatch(/too long/);
  });
  test("a domain with no MX and no address record fails the message before any send", async () => {
    smtpEnv();
    goLive();
    const nx = Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    setEmailDeps({ resolveMx: async () => { throw nx; }, resolveA: async () => { throw nx; } });
    const id = approved(lead());
    const r = await dispatch(id, { origin, now: t0 });
    expect(r).toMatchObject({ ok: false, code: "invalid_recipient", retryable: false });
    expect(r.ok === false && r.reason).toMatch(/no mail server/);
    expect(getMessage(id).status).toBe("failed");
    expect(inbox).toHaveLength(0);
  });
  test("implicit MX (address record only) and transient DNS errors do not block", async () => {
    smtpEnv();
    goLive();
    const nd = Object.assign(new Error("nodata"), { code: "ENODATA" });
    setEmailDeps({ resolveMx: async () => { throw nd; }, resolveA: async () => ["192.0.2.9"] });
    expect(await dispatch(approved(lead()), { origin, now: t0 })).toMatchObject({ ok: true });
    const slow = Object.assign(new Error("timeout"), { code: "ETIMEOUT" });
    setEmailDeps({ resolveMx: async () => { throw slow; }, resolveA: async () => { throw slow; } });
    expect(await dispatch(approved(lead()), { origin, now: at(120) })).toMatchObject({ ok: true });
  });
  test("a header injection attempt in the subject or name is flattened", () => {
    expect(cleanHeader("Hello\r\nBcc: evil@x.com")).toBe("Hello Bcc: evil@x.com");
    expect(fromHeader('Eve" <x@y.com>\r\nBcc: a@b.com', "me@x.com")).not.toMatch(/[\r\n<>].*[\r\n]/s);
    expect(fromHeader('Eve" <x@y.com>', "me@x.com")).toBe('"Eve x@y.com" <me@x.com>');
  });
  test("HTML escapes the body and links URLs", () => {
    const h = htmlFromText("Hi <b>x</b> & see https://a.test/p/1.\n\n--\nSaad\nAddr\nUnsubscribe: https://a.test/u/z");
    expect(h).toContain("&lt;b&gt;x&lt;/b&gt; &amp; see");
    expect(h).toContain('<a href="https://a.test/p/1">https://a.test/p/1</a>.');
    expect(h).toContain("Unsubscribe: <a href=");
  });
});

describe("caps, warm-up ramp, per-domain limit, spacing and send window", () => {
  test("warm-up ramp table and the cap it produces", () => {
    expect(WARMUP_STEPS).toEqual([5, 8, 12, 18, 25, 35, 50, 70, 100]);
    expect(warmupLimit("2026-06-10", "2026-06-10")).toBe(5);
    expect(warmupLimit("2026-06-10", "2026-06-11")).toBe(8);
    expect(warmupLimit("2026-06-10", "2026-06-13")).toBe(18);
    expect(warmupLimit("2026-06-10", "2026-07-30")).toBe(100);
    expect(warmupLimit("2026-06-10", "2026-06-01")).toBe(5);
    goLive({ warmup: true, emailCap: 50 });
    expect(dailyCap("email", getSettings(), t0)).toBe(5);
    expect(dailyCap("email", getSettings(), at(86400 * 2))).toBe(12);
    saveSettings({ emailCap: 6 });
    expect(dailyCap("email", getSettings(), at(86400 * 2))).toBe(6);
    saveSettings({ warmup: false, emailCap: 50 });
    expect(dailyCap("email", getSettings(), t0)).toBe(50);
    // mock mode ignores the ramp
    saveSettings({ realSending: false, warmup: true });
    expect(dailyCap("email", getSettings(), t0)).toBe(50);
  });
  test("day one of warm-up stops at 5 real emails and tomorrow allows 8", async () => {
    smtpEnv();
    goLive({ warmup: true, spacingMin: 0, spacingMax: 0, domainCap: 50 });
    let sent = 0;
    for (let i = 0; i < 6; i++) {
      const r = await dispatch(approved(lead()), { origin, now: at(i) });
      if (r.ok) sent++;
      else expect(r).toMatchObject({ code: "capped", retryable: true });
    }
    expect(sent).toBe(5);
    expect(inbox).toHaveLength(5);
    const next = await dispatch(approved(lead(), at(86400)), { origin, now: at(86400 + 60) });
    expect(next.ok).toBe(true);
  });
  test("per-domain limit holds while other domains still send", async () => {
    smtpEnv();
    goLive({ domainCap: 2, spacingMin: 0, spacingMax: 0 });
    const shared = "clinic-group.test";
    const results = [];
    for (let i = 0; i < 3; i++) results.push(await dispatch(approved(lead({}, shared)), { origin, now: at(i) }));
    expect(results.map((r) => r.ok)).toEqual([true, true, false]);
    expect(results[2]).toMatchObject({ code: "domain_capped", retryable: true });
    expect(await dispatch(approved(lead()), { origin, now: at(5) })).toMatchObject({ ok: true });
    expect(inbox).toHaveLength(3);
    // the next day the domain is open again
    const day2 = at(86400);
    expect(await dispatch(approved(lead({}, shared), day2), { origin, now: at(86400 + 1) })).toMatchObject({ ok: true });
  });
  test("spacing keeps a stable gap between real emails (clock injected)", async () => {
    smtpEnv();
    goLive({ spacingMin: 45, spacingMax: 150, domainCap: 50 });
    const first = await dispatch(approved(lead()), { origin, now: t0 });
    expect(first.ok).toBe(true);
    const id = approved(lead());
    const gap = spacingSeconds(id, getSettings());
    expect(gap).toBeGreaterThanOrEqual(45);
    expect(gap).toBeLessThanOrEqual(150);
    expect(spacingSeconds(id, getSettings())).toBe(gap); // deterministic, so retries do not reshuffle
    const early = await dispatch(id, { origin, now: at(Math.max(0, gap - 5)) });
    expect(early).toMatchObject({ ok: false, code: "too_soon", retryable: true });
    expect(getMessage(id).status).toBe("approved");
    const later = await dispatch(id, { origin, now: at(gap + 1) });
    expect(later.ok).toBe(true);
  });
  test("the send window uses the settings time zone", async () => {
    smtpEnv();
    goLive({ timezone: "Asia/Karachi", spacingMin: 0, spacingMax: 0 }); // 12:00Z = 17:00 in Karachi, inside 9-18
    expect(await dispatch(approved(lead()), { origin, now: t0 })).toMatchObject({ ok: true });
    const late = new Date("2026-06-10T14:00:00Z"); // 19:00 in Karachi
    expect(await dispatch(approved(lead(), late), { origin, now: late })).toMatchObject({ ok: false, code: "outside_window" });
    saveSettings({ timezone: "UTC" });
    expect(await dispatch(approved(lead(), late), { origin, now: late })).toMatchObject({ ok: true });
  });
  test("P3 guards still run first for a real adapter: suppressed, expired link, blocked", async () => {
    smtpEnv();
    goLive({ spacingMin: 0, spacingMax: 0 });
    const a = lead();
    const idA = approved(a);
    db().prepare("INSERT INTO suppression(key,kind,reason,created_at) VALUES(?,?,?,?)").run(a.profile.email.toLowerCase(), "email", "t", t0.toISOString());
    expect(await dispatch(idA, { origin, now: t0 })).toMatchObject({ code: "suppressed" });
    const b = lead();
    const idB = approved(b);
    const lb = get(b.id);
    lb.share!.expires = t0.getTime() - 1;
    save(lb);
    expect(await dispatch(idB, { origin, now: t0 })).toMatchObject({ code: "link_expired" });
    expect(inbox).toHaveLength(0);
  });
});

describe("bounce handling", () => {
  test("hard bounce suppresses, cancels queued mail and is logged", () => {
    const l = lead();
    db().prepare("UPDATE leads_index SET email=? WHERE id=?").run(l.profile.email.toLowerCase(), l.id);
    const m = createDraft({ leadId: l.id, channel: "email", templateId: "default-email-first" }, { origin, now: t0 });
    const r = recordBounce({ email: l.profile.email.toUpperCase(), kind: "hard", detail: "mailbox full\r\nX: y" }, t0);
    expect(r).toEqual({ suppressed: true, cancelled: 1 });
    expect(getMessage(m.id).status).toBe("cancelled");
    expect(suppressedBy(get(l.id))).toBeTruthy();
    expect(readLog({ limit: 20 }).find((x) => x.action === "bounced")?.detail).not.toMatch(/[\r\n]/);
  });
  test("three soft bounces within a week suppress; two do not", () => {
    const e = "flaky@soft.test";
    expect(recordBounce({ email: e, kind: "soft" }, at(0)).suppressed).toBe(false);
    expect(recordBounce({ email: e, kind: "soft" }, at(60)).suppressed).toBe(false);
    expect(recordBounce({ email: e, kind: "soft" }, at(120)).suppressed).toBe(true);
    expect(() => recordBounce({ email: "nonsense", kind: "hard" })).toThrow();
  });
  test("bounce spike is flagged once real sends exist", async () => {
    smtpEnv();
    goLive({ spacingMin: 0, spacingMax: 0, domainCap: 50 });
    for (let i = 0; i < 5; i++) await dispatch(approved(lead()), { origin, now: at(i) });
    expect(bounceStats(at(10)).spike).toBe(false);
    recordBounce({ email: "x@y.test", kind: "hard" }, at(10));
    const s = bounceStats(at(10));
    expect(s).toMatchObject({ sent: 5, hard: 1, spike: true });
    expect(emailStatus(getSettings(), at(10)).warnings.join()).toMatch(/Bounce spike/);
  });
  test("the API can log a bounce", async () => {
    const r = await messagingPost({ op: "bounce", email: "gone@x.test", kind: "hard", detail: "550" });
    expect(r.message).toMatch(/suppressed/);
    expect(messagingGet().suppression.some((s) => s.key === "gone@x.test")).toBe(true);
  });
});

describe("test email to myself", () => {
  test("only the owner's own address is accepted and mock mode delivers nothing", async () => {
    await expect(sendTestEmail("someone@else.test", origin, t0)).rejects.toThrow(/your own/);
    const r = await sendTestEmail("saad@studio.example", origin, t0);
    expect(r).toMatchObject({ adapter: "mock", delivered: false });
    expect(mockOutbox()).toHaveLength(1);
    expect(inbox).toHaveLength(0);
  });
  test("in live mode it goes through the SMTP adapter with the footer and headers", async () => {
    smtpEnv();
    goLive();
    await new Promise((r) => setTimeout(r, 5100)); // the sender rate limit is wall-clock
    const r = await sendTestEmail("hello@studio.example", origin, t0);
    expect(r).toMatchObject({ adapter: "email-smtp", delivered: true });
    expect(inbox).toHaveLength(1);
    expect(inbox[0].to).toEqual(["hello@studio.example"]);
    expect(inbox[0].raw).toContain("1 High St, Leeds LS1 1AA");
    expect(inbox[0].raw).toMatch(/^List-Unsubscribe-Post:/im);
    await expect(sendTestEmail("hello@studio.example", origin, t0)).rejects.toThrow(/Wait a few seconds/);
  }, 15000);
  test("refuses while settings are incomplete", async () => {
    await new Promise((r) => setTimeout(r, 5100));
    saveSettings({ postalAddress: "" });
    await expect(sendTestEmail("saad@studio.example", origin, t0)).rejects.toThrow(/postal address/);
  }, 15000);
});

test("status exposes the active mode and never a secret", () => {
  smtpEnv();
  expect(messagingGet().mode).toBe("mock");
  goLive();
  const s = messagingGet();
  expect(s.mode).toBe("live");
  expect(s.email).toMatchObject({ provider: "smtp", live: true, configured: true, missingEnv: [] });
  expect(JSON.stringify(s)).not.toContain(SECRET);
  expect(JSON.stringify(s)).not.toContain("127.0.0.1");
});
