import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { saveSettings } from "../lib/studio/messaging/settings";
import { resetMockOutbox, setAdapters, mockOutbox, type ChannelAdapter } from "../lib/studio/messaging/adapter";
import { approve, createDraft } from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { logReply } from "../lib/studio/inbox/intake";
import { getNotifySettings, saveNotifySettings, inQuiet } from "../lib/studio/notify/settings";
import { browserFeed, deliverPending, emit, listNotifications, notify, setRead, unreadCount, deliveryReport, STALE_MS } from "../lib/studio/notify/dispatcher";
import { setTransports, setTelegramFetch, telegramTransport, emailTransport, type Transport } from "../lib/studio/notify/transports";
import { buildDigest, digestText, runDigest, lastDigestDate } from "../lib/studio/notify/digest";
import { notifyCapReached, notifyPitchOpened, notifyTick, scanFollowUps } from "../lib/studio/notify/events";
import { scrub, TITLES, TYPES } from "../lib/studio/notify/types";
import { act, state } from "../lib/studio/notify/api";

const dir = "exports/studio-p12-test-" + randomUUID();
const origin = "http://studio.test";
// 2026-06-10 is a Wednesday. Karachi is UTC+5 (no DST).
const t = (iso: string) => new Date(iso);
let n = 0;
const sent: { channel: string; title: string; body: string }[] = [];
const fake = (channel: string, fail = 0): Transport => {
  let left = fail;
  return {
    ready: () => null,
    async send(a) {
      if (left-- > 0) throw Error("boom for owner@secret.example");
      sent.push({ channel, title: a.title, body: a.body });
    },
  };
};
function lead(name = "Notify Business", extra: Record<string, unknown> = {}) {
  const [id] = add([profile.parse({ name: name + " " + ++n, industry: "Dental", city: "Leeds", contact: "Alex", email: `owner${n}@notify${n}.test`, phone: "+4478310000" + String(n).padStart(2, "0"), state: "Missing", ...extra })]);
  return get(id);
}
const all = (channel: "email" | "telegram" | "browser") => ({ app: true, email: false, telegram: false, browser: false, [channel]: true });
function everywhere(extra: Record<string, unknown> = {}) {
  const on = { app: true, email: true, telegram: true, browser: true };
  saveNotifySettings({ timezone: "UTC", email: "owner-alerts@studio.example", telegramChatId: "123456789", types: Object.fromEntries(TYPES.map((x) => [x, on])), ...extra });
}
const rows = (sql: string) => db().prepare(sql).all() as Record<string, unknown>[];

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_MOCK_OUTBOX = "memory";
  process.env.TELEGRAM_BOT_TOKEN = "123:test-token-not-real";
  delete process.env.STUDIO_SENDER;
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  db().exec("DELETE FROM notifications; DELETE FROM notification_deliveries; DELETE FROM studio_settings WHERE name IN ('notify','notify_last_digest','notify_followup_seen'); DELETE FROM tasks; DELETE FROM messages; DELETE FROM leads_index; DELETE FROM leads;");
  sent.length = 0;
  resetMockOutbox();
  setTransports({ email: fake("email"), telegram: fake("telegram") });
  setTelegramFetch(undefined);
  saveSettings({ sender: "Saad", postalAddress: "1 High St, Leeds", emailCap: 100, whatsappCap: 100, windowStart: 0, windowEnd: 24, timezone: "UTC", whatsappMode: "mock", fromEmail: "saad@studio.example" });
});

test("defaults: only the in-app centre is on, nothing leaves the app", async () => {
  const s = getNotifySettings();
  for (const type of TYPES) expect(s.types[type]).toEqual({ app: true, email: false, telegram: false, browser: false });
  const a = emit({ type: "reply_logged", body: "A replied" });
  expect(a?.title).toBe("Reply received");
  expect(rows("SELECT * FROM notification_deliveries")).toHaveLength(0);
  expect(await deliverPending(t("2026-06-10T12:00:00Z"))).toMatchObject({ sent: 0 });
  expect(sent).toHaveLength(0);
});

test("titles are fixed words and every body is scrubbed of contact details and link tokens", () => {
  expect(Object.values(TITLES).join(" ")).not.toMatch(/@|\d{4}/);
  const dirty = "Mail alex@bigcorp.com or call +44 7700 900123 / 0300-1234567 via https://x.test/p/0123456789abcdef0123456789abcdef and /u/aaaaaaaaaaaaaaaaaaaaaaaa";
  const clean = scrub(dirty);
  expect(clean).not.toMatch(/alex@|7700|1234567|https?:|0123456789abcdef/);
  expect(clean).toContain("[email hidden]");
  const a = emit({ type: "send_failed", body: dirty })!;
  expect(a.title).toBe("Send failed");
  expect(a.body).not.toMatch(/@bigcorp|7700/);
  // a lead's real contact never reaches any stored alert, whatever event produced it
  const l = lead("Contact Cafe");
  logReply({ leadId: l.id, channel: "email", text: `call me on ${l.profile.phone} or ${l.profile.email}` }, t("2026-06-10T10:00:00Z"));
  for (const r of listNotifications()) {
    expect(r.title + r.body).not.toContain(l.profile.email);
    expect(r.title + r.body).not.toContain(l.profile.phone);
  }
});

test("dispatcher sends to each switched-on channel with mock transports, title only fixed words", async () => {
  everywhere();
  const l = lead("Dispatch Dental");
  notifyPitchOpened(l.id, "Mozilla/5.0 Chrome", t("2026-06-10T10:00:00Z"));
  const r = await deliverPending(t("2026-06-10T10:00:01Z"));
  expect(r.sent).toBe(2);
  expect(sent.map((x) => x.channel).sort()).toEqual(["email", "telegram"]);
  for (const x of sent) {
    expect(x.title).toBe("Pitch opened");
    expect(x.title).not.toMatch(/Dispatch|@|\d/);
  }
  const [n0] = listNotifications();
  expect(deliveryReport(n0.id).map((d) => `${d.channel}:${d.status}`).sort()).toEqual(["browser:pending", "email:sent", "telegram:sent"]);
  // a second pass sends nothing again
  expect((await deliverPending(t("2026-06-10T10:00:02Z"))).sent).toBe(0);
});

test("per-type toggles: a type switched off everywhere is not stored; app-off stays out of the centre", () => {
  const off = { app: false, email: false, telegram: false, browser: false };
  saveNotifySettings({ types: { ...getNotifySettings().types, reply_logged: off, cap_reached: { ...off, email: true } } });
  expect(emit({ type: "reply_logged", body: "x" })).toBeNull();
  expect(emit({ type: "cap_reached", body: "x" })).not.toBeNull();
  expect(listNotifications()).toHaveLength(0); // email-only: delivered outside, hidden from the centre
  expect(unreadCount()).toBe(0);
  expect(emit({ type: "pitch_opened", body: "x" })).not.toBeNull();
  expect(unreadCount()).toBe(1);
});

test("dedupe keys store an alert once", () => {
  expect(emit({ type: "cap_reached", body: "a", dedupeKey: "k1" })).not.toBeNull();
  expect(emit({ type: "cap_reached", body: "b", dedupeKey: "k1" })).toBeNull();
  expect(listNotifications()).toHaveLength(1);
});

test("quiet hours: window across midnight in the owner's time zone, external alerts held then sent", async () => {
  everywhere({ timezone: "Asia/Karachi", quietEnabled: true, quietStart: "22:00", quietEnd: "07:00" });
  const s = getNotifySettings();
  expect(inQuiet(t("2026-06-10T18:30:00Z"), s)).toBe(true); // 23:30 in Karachi
  expect(inQuiet(t("2026-06-10T01:00:00Z"), s)).toBe(true); // 06:00 Karachi
  expect(inQuiet(t("2026-06-10T02:00:00Z"), s)).toBe(false); // 07:00 Karachi: quiet ends exactly here
  expect(inQuiet(t("2026-06-10T12:00:00Z"), s)).toBe(false); // 17:00
  saveNotifySettings({ quietEnabled: false });
  expect(inQuiet(t("2026-06-10T18:30:00Z"), getNotifySettings())).toBe(false);
  saveNotifySettings({ quietEnabled: true });

  emit({ type: "reply_logged", body: "Held reply", now: t("2026-06-10T18:30:00Z") });
  expect(listNotifications()).toHaveLength(1); // the centre still gets it
  expect((await deliverPending(t("2026-06-10T18:31:00Z"))).held).toBe(2);
  expect(sent).toHaveLength(0);
  expect(browserFeed(t("2026-06-10T18:31:00Z"))).toHaveLength(0);
  // quiet hours end at 07:00 Karachi = 02:00 UTC: delivered then
  const r = await deliverPending(t("2026-06-11T02:00:00Z"));
  expect(r.sent).toBe(2);
});

test("a held alert older than 12 hours is dropped instead of arriving stale", async () => {
  everywhere();
  emit({ type: "reply_logged", body: "Old", now: t("2026-06-10T00:00:00Z") });
  const r = await deliverPending(new Date(t("2026-06-10T00:00:00Z").getTime() + STALE_MS + 60_000));
  expect(r).toMatchObject({ expired: 2, sent: 0 });
  expect(sent).toHaveLength(0);
});

test("a transport failure retries, then gives up, and never throws or blocks", async () => {
  everywhere({ types: Object.fromEntries(TYPES.map((x) => [x, all("email")])) });
  setTransports({ email: fake("email", 99), telegram: fake("telegram") });
  const a = emit({ type: "send_failed", body: "x" })!;
  for (let i = 0; i < 4; i++) await expect(deliverPending(t("2026-06-10T10:00:00Z"))).resolves.toBeDefined();
  const d = deliveryReport(a.id).find((x) => x.channel === "email")!;
  expect(d).toMatchObject({ status: "failed", attempts: 3 });
  expect(d.error).not.toContain("owner@secret.example"); // error text is scrubbed before it is stored
  // one failing transport does not stop the other
  everywhere();
  setTransports({ email: fake("email", 99), telegram: fake("telegram") });
  emit({ type: "reply_logged", body: "y" });
  await deliverPending(t("2026-06-10T10:00:00Z"));
  expect(sent.map((x) => x.channel)).toEqual(["telegram"]);
});

test("a transport that throws synchronously, a broken table or a notify() failure never reaches the caller", async () => {
  everywhere();
  setTransports({ email: { ready: () => null, send: () => { throw Error("sync"); } }, telegram: { ready: () => { throw Error("ready"); }, send: async () => {} } });
  emit({ type: "reply_logged", body: "z" });
  await expect(deliverPending(t("2026-06-10T10:00:00Z"))).resolves.toBeDefined();
  db().exec("ALTER TABLE notifications RENAME TO notifications_x");
  try {
    expect(() => notify({ type: "reply_logged", body: "no table" })).not.toThrow();
    expect(notify({ type: "reply_logged", body: "no table" })).toBeNull();
  } finally {
    db().exec("ALTER TABLE notifications_x RENAME TO notifications");
  }
});

test("channels that are not set up are skipped with a reason, not retried forever", async () => {
  everywhere({ email: "", telegramChatId: "" });
  setTransports({});
  const a = emit({ type: "reply_logged", body: "x" })!;
  await deliverPending(t("2026-06-10T10:00:00Z"));
  const rep = deliveryReport(a.id);
  expect(rep.find((d) => d.channel === "email")).toMatchObject({ status: "skipped", error: "No alert email address set" });
  expect(rep.find((d) => d.channel === "telegram")?.status).toBe("skipped");
});

test("real Telegram is never called in tests; the transport posts only the fixed title and scrubbed body to the bot API when a fake fetch is injected", async () => {
  const s = { ...getNotifySettings(), telegramChatId: "123456789" };
  expect(telegramTransport.ready(s)).toMatch(/disabled in tests/);
  const calls: { url: string; body: Record<string, string> }[] = [];
  setTelegramFetch((async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch);
  expect(telegramTransport.ready(s)).toBeNull();
  await telegramTransport.send({ id: "1", type: "reply_logged", title: "Reply received", body: "Cafe replied by email.", leadId: null, link: "/studio" }, s);
  expect(calls[0].url).toContain("api.telegram.org/bot");
  expect(calls[0].body).toMatchObject({ chat_id: "123456789" });
  expect(calls[0].body.text.startsWith("Reply received\n")).toBe(true);
  setTelegramFetch((async () => new Response("no", { status: 500 })) as unknown as typeof fetch);
  await expect(telegramTransport.send({ id: "1", type: "reply_logged", title: "t", body: "b", leadId: null, link: "" }, s)).rejects.toThrow("500");
  delete process.env.TELEGRAM_BOT_TOKEN;
  setTelegramFetch(undefined);
  expect(telegramTransport.ready(s)).toMatch(/TELEGRAM_BOT_TOKEN/);
  process.env.TELEGRAM_BOT_TOKEN = "123:test-token-not-real";
});

test("email alerts use the Mock adapter by default: written to the mock outbox, nothing delivered", async () => {
  const s = { ...getNotifySettings(), email: "owner-alerts@studio.example" };
  await emailTransport.send({ id: "e1", type: "reply_logged", title: "Reply received", body: "Cafe replied by email.", leadId: null, link: "/studio" }, s);
  const out = mockOutbox();
  expect(out).toHaveLength(1);
  expect(out[0].to).toBe("owner-alerts@studio.example");
  expect(out[0].subject).toBe("[Studio] Reply received");
});

test("browser alerts are handed to an open tab once and expire if no tab fetched them", () => {
  everywhere();
  emit({ type: "reply_logged", body: "Tab", now: t("2026-06-10T10:00:00Z") });
  expect(browserFeed(t("2026-06-10T10:00:30Z"))).toHaveLength(1);
  expect(browserFeed(t("2026-06-10T10:00:31Z"))).toHaveLength(0);
  emit({ type: "send_failed", body: "Late", now: t("2026-06-10T11:00:00Z") });
  expect(browserFeed(t("2026-06-10T11:30:00Z"))).toHaveLength(0);
  const status = rows("SELECT status FROM notification_deliveries WHERE channel='browser' ORDER BY id").map((r) => r.status);
  expect(status).toEqual(["sent", "expired"]);
});

test("read / unread state and mark all read", () => {
  const ids = [emit({ type: "reply_logged", body: "1" })!.id, emit({ type: "reply_logged", body: "2" })!.id, emit({ type: "reply_logged", body: "3" })!.id];
  expect(unreadCount()).toBe(3);
  setRead([ids[0]], true);
  expect(unreadCount()).toBe(2);
  expect(listNotifications({ unread: true })).toHaveLength(2);
  setRead([ids[0]], false);
  expect(unreadCount()).toBe(3);
  expect(setRead("all", true)).toBe(3);
  expect(unreadCount()).toBe(0);
  expect(setRead("all", false)).toBe(3);
});

test("events: reply, cap reached, send failed and pitch opened create the right alerts once", async () => {
  const l = lead("Event Ents");
  logReply({ leadId: l.id, channel: "email", text: "Interested, tell me more" }, t("2026-06-10T10:00:00Z"));
  expect(listNotifications().map((x) => x.type)).toContain("reply_logged");
  notifyCapReached("email", "Daily email cap reached (10/10)", t("2026-06-10T10:00:00Z"));
  notifyCapReached("email", "Daily email cap reached (10/10)", t("2026-06-10T15:00:00Z"));
  expect(listNotifications().filter((x) => x.type === "cap_reached")).toHaveLength(1);
  notifyCapReached("email", "Daily email cap reached (10/10)", t("2026-06-11T09:00:00Z"));
  expect(listNotifications().filter((x) => x.type === "cap_reached")).toHaveLength(2);
  // bots and link previews do not count as an owner-worthy open; repeated opens in the same hour are one alert
  expect(notifyPitchOpened(l.id, "WhatsApp/2.23 A", t("2026-06-10T10:00:00Z"))).toBeNull();
  expect(notifyPitchOpened(l.id, "facebookexternalhit/1.1", t("2026-06-10T10:00:00Z"))).toBeNull();
  expect(notifyPitchOpened(l.id, "Mozilla/5.0 (Windows) Chrome/120", t("2026-06-10T10:00:00Z"))).not.toBeNull();
  expect(notifyPitchOpened(l.id, "Mozilla/5.0 (Windows) Chrome/120", t("2026-06-10T10:30:00Z"))).toBeNull();
  expect(notifyPitchOpened(l.id, "Mozilla/5.0 (Windows) Chrome/120", t("2026-06-10T11:30:00Z"))).not.toBeNull();
});

test("a real send hitting the cap or a failing adapter raises alerts, and the send result is unchanged", async () => {
  saveSettings({ emailCap: 1 });
  const ok: ChannelAdapter = { id: "mock", channel: "email", validate: () => ({ ok: true }), async send(m) { return { providerId: "p-" + m.id }; } };
  setAdapters({ email: ok });
  const send = async (l: ReturnType<typeof lead>, at: Date) => {
    const m = createDraft({ leadId: l.id, channel: "email", kind: "manual", subject: "Hi", body: "Hello" }, { origin, now: at });
    approve([m.id], { origin, now: at });
    return dispatch(m.id, { origin, now: at, manual: true });
  };
  const at = t("2026-06-10T10:00:00Z");
  expect((await send(lead("A"), at)).ok).toBe(true);
  const capped = await send(lead("B"), at);
  expect(capped).toMatchObject({ ok: false, code: "capped" });
  expect(listNotifications().some((x) => x.type === "cap_reached")).toBe(true);
  saveSettings({ emailCap: 50 });
  setAdapters({ email: { ...ok, async send() { throw Error("Provider refused the connection"); } } });
  const failed = await send(lead("C"), at);
  expect(failed).toMatchObject({ ok: false, code: "adapter_error" });
  const alert = listNotifications().find((x) => x.type === "send_failed")!;
  expect(alert.body).toContain("Provider refused the connection");
  setAdapters({});
});

test("a broken notification layer cannot stop a send or a reply", async () => {
  const ok: ChannelAdapter = { id: "mock", channel: "email", validate: () => ({ ok: true }), async send(m) { return { providerId: "p-" + m.id }; } };
  setAdapters({ email: ok });
  db().exec("ALTER TABLE notifications RENAME TO notifications_x");
  try {
    const l = lead("Resilient");
    const m = createDraft({ leadId: l.id, channel: "email", kind: "manual", subject: "Hi", body: "Hello" }, { origin, now: t("2026-06-10T10:00:00Z") });
    approve([m.id], { origin, now: t("2026-06-10T10:00:00Z") });
    expect((await dispatch(m.id, { origin, now: t("2026-06-10T10:00:00Z"), manual: true })).ok).toBe(true);
    expect(() => logReply({ leadId: l.id, channel: "email", text: "ok thanks" }, t("2026-06-10T11:00:00Z"))).not.toThrow();
  } finally {
    db().exec("ALTER TABLE notifications_x RENAME TO notifications");
    setAdapters({});
  }
});

test("follow-up alerts: once per lead per day, batched when many are due, none for suppressed leads", () => {
  const day = "2026-06-10";
  const mk = (name: string, due: string, suppressed = false) => {
    const l = lead(name);
    l.follow = due;
    save(l);
    if (suppressed) db().prepare("UPDATE leads_index SET suppressed=1 WHERE id=?").run(l.id);
    return l;
  };
  mk("Due One", day);
  mk("Overdue Two", "2026-06-08");
  mk("Future", "2026-06-20");
  mk("Hushed", day, true);
  expect(scanFollowUps(t(day + "T09:00:00Z"))).toBe(2);
  expect(scanFollowUps(t(day + "T10:00:00Z"))).toBe(0);
  expect(listNotifications().filter((x) => x.type === "follow_up_due")).toHaveLength(2);
  expect(listNotifications().some((x) => /Hushed|Future/.test(x.body))).toBe(false);
  // next day the same overdue lead is announced again
  expect(scanFollowUps(t("2026-06-11T09:00:00Z"))).toBeGreaterThanOrEqual(2);
  // a flood becomes one alert
  db().exec("DELETE FROM notifications; DELETE FROM studio_settings WHERE name='notify_followup_seen'");
  for (let i = 0; i < 5; i++) mk("Flood " + i, "2026-06-11");
  scanFollowUps(t("2026-06-12T09:00:00Z"));
  const fu = listNotifications().filter((x) => x.type === "follow_up_due");
  expect(fu).toHaveLength(1);
  expect(fu[0].body).toMatch(/follow-ups are due/);
});

test("digest content: counts and business names only, no contact details or message text", () => {
  const now = t("2026-06-10T09:00:00Z");
  const hot = lead("Hot Roofing", { score: 90 });
  const l = get(hot.id);
  db().prepare("UPDATE leads_index SET score=90 WHERE id=?").run(l.id);
  const due = lead("Due Dental");
  due.follow = "2026-06-10";
  save(due);
  db().prepare("INSERT INTO tasks(id,lead_id,title,done,due_at) VALUES('t1',?,?,0,'2026-06-10')").run(due.id, "Call back about +44 7700 900555");
  const d = buildDigest(now);
  expect(d.followUps.total).toBe(1);
  expect(d.hot.names).toContain(hot.profile.name);
  expect(d.tasks.total).toBe(1);
  const text = digestText(d);
  expect(text).toContain("Follow-ups due: 1");
  expect(text).toContain("Due Dental");
  expect(text).not.toMatch(/@|7700|\+44/);
  expect(text).not.toContain(hot.profile.email);
  expect(Object.keys(d).sort()).toEqual(["date", "followUps", "hot", "sent", "tasks"]);
});

test("digest scheduling with a fake clock: once a day, at the chosen local time, catch-up the same day", () => {
  saveNotifySettings({ timezone: "Asia/Karachi", digest: { enabled: true, time: "08:30", channels: { app: true, email: false, telegram: false, browser: false } } });
  const at = (iso: string) => runDigest(t(iso));
  // 08:29 Karachi (= 03:29 UTC): too early
  expect(at("2026-06-10T03:29:00Z")).toMatchObject({ sent: false, reason: "not yet" });
  expect(listNotifications()).toHaveLength(0);
  // 08:30 Karachi: sent
  expect(at("2026-06-10T03:30:00Z").sent).toBe(true);
  expect(lastDigestDate()).toBe("2026-06-10");
  // same local day, later ticks: not repeated
  expect(at("2026-06-10T03:31:00Z")).toMatchObject({ sent: false, reason: "already sent" });
  expect(at("2026-06-10T18:00:00Z")).toMatchObject({ sent: false, reason: "already sent" }); // 23:00 Karachi
  // 00:30 Karachi next day (19:30 UTC) is a new local date but before 08:30: not yet
  expect(at("2026-06-10T19:30:00Z")).toMatchObject({ sent: false, reason: "not yet" });
  // worker was down until 14:00 Karachi: catches up the same day, once
  expect(at("2026-06-11T09:00:00Z").sent).toBe(true);
  expect(at("2026-06-11T09:01:00Z").sent).toBe(false);
  expect(listNotifications().filter((x) => x.type === "digest")).toHaveLength(2);
  // disabled: nothing, even at the right time
  saveNotifySettings({ digest: { enabled: false, time: "08:30", channels: { app: true, email: false, telegram: false, browser: false } } });
  expect(at("2026-06-12T05:00:00Z")).toMatchObject({ sent: false, reason: "off" });
});

test("digest respects quiet hours for outside channels and uses its own channel switches", async () => {
  everywhere({ quietEnabled: true, quietStart: "07:00", quietEnd: "09:00", digest: { enabled: true, time: "08:00", channels: { app: true, email: true, telegram: false, browser: false } } });
  expect(runDigest(t("2026-06-10T08:00:00Z")).sent).toBe(true);
  expect(listNotifications().filter((x) => x.type === "digest")).toHaveLength(1);
  await deliverPending(t("2026-06-10T08:05:00Z"));
  expect(sent).toHaveLength(0); // held: it is 08:05 and quiet hours run until 09:00
  await deliverPending(t("2026-06-10T09:00:00Z"));
  expect(sent.map((x) => x.channel)).toEqual(["email"]); // only the channel the digest chose
  expect(sent[0].title).toBe("Daily digest");
});

test("notifyTick runs follow-ups, digest and delivery together and swallows errors", async () => {
  everywhere({ digest: { enabled: true, time: "00:00", channels: { app: true, email: true, telegram: false, browser: false } } });
  const l = lead("Tick Tack");
  l.follow = "2026-06-10";
  save(l);
  const r = await notifyTick(t("2026-06-10T09:00:00Z"));
  expect(r).toMatchObject({ followUps: 1, digest: true });
  expect(r.sent).toBeGreaterThanOrEqual(1);
  expect(sent.map((x) => x.channel).sort()).toEqual(["email", "email", "telegram"]); // follow-up on two channels, digest on email only
  db().exec("ALTER TABLE notifications RENAME TO notifications_x");
  try {
    await expect(notifyTick(t("2026-06-11T09:00:00Z"))).resolves.toBeDefined();
  } finally {
    db().exec("ALTER TABLE notifications_x RENAME TO notifications");
  }
});

test("API state and actions: settings validate, digest-now works, unknown actions are refused", () => {
  const now = t("2026-06-10T09:00:00Z");
  emit({ type: "reply_logged", body: "1", now });
  expect(state(now).unread).toBe(1);
  expect(act({ op: "read", ids: "all" }, now).unread).toBe(0);
  expect(act({ op: "unread", ids: "all" }, now).unread).toBe(1);
  expect(() => act({ op: "settings", settings: { email: "not-an-email" } }, now)).toThrow();
  expect(() => act({ op: "settings", settings: { quietStart: "25:00" } }, now)).toThrow();
  expect(() => act({ op: "settings", settings: { timezone: "Mars/Base" } }, now)).toThrow();
  expect(() => act({ op: "settings", settings: { telegramChatId: "not a chat" } }, now)).toThrow();
  const saved = act({ op: "settings", settings: { quietEnabled: true, quietStart: "22:00", quietEnd: "06:30", digest: { enabled: true, time: "07:45", channels: { app: true, email: false, telegram: false, browser: false } } } }, now);
  expect(saved.settings).toMatchObject({ quietEnabled: true, quietEnd: "06:30" });
  expect(saved.settings.digest.time).toBe("07:45");
  expect(act({ op: "digest-now" }, now).items.some((x) => x.type === "digest")).toBe(true);
  expect(() => act({ op: "send-to-lead" }, now)).toThrow("Unknown action");
  expect(state(now).capabilities.emailMode).toBe("mock");
});
