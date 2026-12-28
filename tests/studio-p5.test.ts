import { test, expect, beforeAll, afterAll, beforeEach, describe } from "vitest";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { getSettings, saveSettings, missingSettings } from "../lib/studio/messaging/settings";
import { adapterFor, mockOutbox, resetMockOutbox, setAdapters } from "../lib/studio/messaging/adapter";
import { approve, createDraft, getMessage } from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { readLog } from "../lib/studio/messaging/log";
import { suppressedBy } from "../lib/studio/messaging/suppression";
import { suppressLead } from "../lib/studio/messaging/optout";
import { normalisePhone, waLink, MAX_LINK } from "../lib/studio/messaging/whatsapp";
import { setWhatsappDeps, cloudPayload } from "../lib/studio/messaging/whatsapp-cloud";
import { confirmSent, hasOptIn, setOptIn, whatsappStatus } from "../lib/studio/messaging/whatsapp-flow";
import { messagingGet, messagingPost, messagesPost } from "../lib/studio/messaging/api";

const dir = "exports/studio-p5-test-" + randomUUID();
const origin = "http://studio.test";
const t0 = new Date("2026-06-10T12:00:00Z");
let n = 0;
const TOKEN = "EAAG-p5-secret-token-xyz";

function lead(over: Partial<Lead["profile"]> = {}) {
  n++;
  const [id] = add([
    profile.parse({
      name: "Harbour Dental " + n,
      industry: "Dental",
      city: "Leeds",
      contact: "Alex",
      email: `owner${n}@biz${n}.test`,
      phone: "+4478000000" + String(n).padStart(2, "0"),
      state: "Missing",
      ...over,
    }),
  ]);
  const l = get(id);
  l.share = {
    token: n.toString(16).padStart(48, "c"),
    expires: Date.now() + 365 * 86400000,
    profile: l.profile,
    demo: { headline: "h", intro: "i", cta: "Book", reference: "r", accent: "#000", style: "s", art: "" },
    offer: { scope: "s", price: 1, timeline: "t", booking: "", payment: "", invoice: "", delivery: "" },
    tracking: false,
  } as unknown as NonNullable<Lead["share"]>;
  save(l);
  return get(id);
}
const draft = (l: Lead, templateId = "default-whatsapp-first") =>
  createDraft({ leadId: l.id, channel: "whatsapp", templateId }, { origin, now: t0 });
const approved = (l: Lead, templateId?: string) => {
  const m = draft(l, templateId);
  approve([m.id], { origin, now: t0 });
  return m.id;
};
const base = { sender: "Saad", postalAddress: "1 High St", whatsappCap: 10, windowStart: 9, windowEnd: 18, timezone: "UTC" };
const tpl = {
  first: { name: "website_concept_intro", language: "en_GB", params: ["contact", "business", "pitch_link"] },
  followup: { name: "website_concept_followup", language: "en_GB", params: ["contact", "business"] },
};
const cloudOn = (over: Record<string, unknown> = {}) =>
  saveSettings({
    ...base,
    whatsappMode: "cloud",
    whatsappLive: true,
    confirmRealWhatsapp: true,
    whatsappTemplates: tpl,
    defaultCountry: "GB",
    ...over,
  });
const cloudEnv = () => {
  process.env.WHATSAPP_MODE = "cloud";
  process.env.WHATSAPP_ACCESS_TOKEN = TOKEN;
  process.env.WHATSAPP_PHONE_NUMBER_ID = "123456789012345";
};
type Call = { url: string; init: RequestInit; body: Record<string, unknown> };
let calls: Call[] = [];
let reply: () => Response = () => Response.json({ messages: [{ id: "wamid.TEST1" }] });
const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  calls.push({ url: String(url), init: init ?? {}, body: JSON.parse(String(init?.body ?? "{}")) });
  return reply();
}) as typeof fetch;

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_MOCK_OUTBOX = "memory";
  delete process.env.STUDIO_SENDER;
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  setAdapters({});
  setWhatsappDeps({ fetch: fakeFetch });
  calls = [];
  reply = () => Response.json({ messages: [{ id: "wamid.TEST1" }] });
  delete process.env.WHATSAPP_MODE;
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  resetMockOutbox();
  db().exec("DELETE FROM messages");
  saveSettings({ ...base, whatsappMode: "mock", whatsappLive: false, defaultCountry: "", whatsappTemplates: {} });
});

describe("phone normalisation", () => {
  test.each([
    ["+44 7700 900123", "", "+447700900123"],
    ["0044 7700 900123", "", "+447700900123"],
    ["+44 (0)7700 900123", "", "+447700900123"],
    ["07700 900123", "GB", "+447700900123"],
    ["7700 900123", "GB", "+447700900123"],
    ["447700900123", "GB", "+447700900123"],
    ["0300-1234567", "PK", "+923001234567"],
    ["(300) 123 4567 ext 12", "PK", "+923001234567"],
    ["+92 300 1234567", "GB", "+923001234567"],
    ["(415) 555-2671", "US", "+14155552671"],
  ])("%s with %s → %s", (raw, country, want) => {
    expect(normalisePhone(raw, country)).toMatchObject({ ok: true, e164: want });
  });
  test.each([
    ["", ""],
    ["call me", "GB"],
    ["07700 900123", ""], // national format needs a default country, never guessed
    ["+12", ""],
    ["+0123456789", ""],
    ["+44 7700 900123 4567 8901", ""],
  ])("rejects %j (%s)", (raw, country) => {
    expect(normalisePhone(raw, country).ok).toBe(false);
  });
});

describe("wa.me link builder", () => {
  test("encodes text as UTF-8, keeps line breaks, never includes a plus sign in the number", () => {
    const l = waLink("+447700900123", "Hi Alex & co,\nsee https://x.test/p/ab?c=1 — £5 ✓ سلام");
    expect(l.truncated).toBe(false);
    expect(l.url.startsWith("https://wa.me/447700900123?text=")).toBe(true);
    const text = new URL(l.url).searchParams.get("text");
    expect(text).toBe("Hi Alex & co,\nsee https://x.test/p/ab?c=1 — £5 ✓ سلام");
    expect(l.url).not.toMatch(/[ \n&]/.test(l.url.split("?text=")[1]) ? /$^/ : /\s/);
    expect(l.url.split("?text=")[1]).not.toMatch(/[\s&]/);
  });
  test("long text is shortened at a word boundary and flagged", () => {
    const long = "word ".repeat(1500);
    const l = waLink("+447700900123", long);
    expect(l.truncated).toBe(true);
    expect(l.url.length).toBeLessThanOrEqual(MAX_LINK);
    expect(l.text.endsWith("…")).toBe(true);
    expect(new URL(l.url).searchParams.get("text")).toBe(l.text);
  });
  test("multi-byte text never splits a character when shortened", () => {
    const l = waLink("+447700900123", "😀".repeat(900));
    expect(l.truncated).toBe(true);
    expect(l.url.length).toBeLessThanOrEqual(MAX_LINK);
    expect(() => decodeURIComponent(l.url.split("?text=")[1])).not.toThrow();
  });
  test("control characters are dropped, empty text gives a bare chat link, bad numbers throw", () => {
    expect(waLink("+447700900123", "a\u0000b\r\nc").text).toBe("ab\nc");
    expect(waLink("+447700900123", "  ").url).toBe("https://wa.me/447700900123");
    expect(() => waLink("07700900123", "x")).toThrow();
    expect(() => waLink("+12", "x")).toThrow();
  });
});

describe("assisted mode", () => {
  test("default is mock; nothing opens a link", async () => {
    expect(getSettings().whatsappMode).toBe("mock");
    expect(adapterFor("whatsapp").id).toBe("mock");
  });
  test("returns a wa.me link, sends nothing and waits for the owner to confirm", async () => {
    saveSettings({ ...base, whatsappMode: "assisted", defaultCountry: "GB" });
    expect(adapterFor("whatsapp").id).toBe("whatsapp-assisted");
    const l = lead({ phone: "07700 900123" });
    const id = approved(l);
    const r = await dispatch(id, { origin, now: t0, manual: true });
    expect(r).toMatchObject({ ok: true, status: "awaiting_confirmation", to: "+447700900123" });
    if (!r.ok || r.status !== "awaiting_confirmation") throw Error("expected a link");
    expect(r.url).toMatch(/^https:\/\/wa\.me\/447700900123\?text=/);
    expect(new URL(r.url).searchParams.get("text")).toContain("Alex");
    expect(getMessage(id).status).toBe("approved");
    expect(mockOutbox()).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(readLog({ messageId: id }).map((x) => x.action)).toContain("wa_link");
    // owner presses Send in WhatsApp, then confirms
    confirmSent(id, { origin, now: t0 });
    const m = getMessage(id);
    expect(m).toMatchObject({ status: "sent", provider: "whatsapp-assisted" });
    expect((db().prepare("SELECT recipient FROM messages WHERE id=?").get(id) as { recipient: string }).recipient).toBe("447700900123");
    expect(get(l.id).stage).toBe("Contacted");
    expect(get(l.id).sent).toBe(1);
    expect(readLog({ messageId: id }).map((x) => x.action)).toContain("sent");
    expect(() => confirmSent(id, { origin, now: t0 })).toThrow(/sent message cannot/);
  });
  test("guards still run: suppressed, capped, window, settings, invalid number", async () => {
    saveSettings({ ...base, whatsappMode: "assisted", defaultCountry: "GB", whatsappCap: 1 });
    const bad = lead({ phone: "no phone here 12345678" });
    // bad numbers cannot even be drafted in assisted mode
    expect(() => draft(bad)).toThrow(/WhatsApp number/);
    const a = lead();
    const idA = approved(a);
    const outside = await dispatch(idA, { origin, now: new Date("2026-06-10T22:00:00Z"), manual: true });
    expect(outside).toMatchObject({ ok: false, code: "outside_window" });
    // cap: one confirmed send fills the cap of 1
    expect((await dispatch(idA, { origin, now: t0, manual: true })).ok).toBe(true);
    confirmSent(idA, { origin, now: t0 });
    const b = lead();
    expect(await dispatch(approved(b), { origin, now: t0, manual: true })).toMatchObject({ ok: false, code: "capped" });
    // suppression after approval cancels and never produces a link
    saveSettings({ ...base, whatsappMode: "assisted", defaultCountry: "GB", whatsappCap: 5 });
    const c = lead();
    const idC = approved(c);
    const cc = get(c.id);
    suppressLead(cc, "stop", t0);
    save(cc);
    expect(await dispatch(idC, { origin, now: t0, manual: true })).toMatchObject({ ok: false, code: expect.stringMatching(/suppressed|blocked|not_sendable/) });
    expect(() => confirmSent(idC, { origin, now: t0 })).toThrow(/cancelled message cannot/);
    saveSettings({ ...base, sender: "", whatsappMode: "assisted", defaultCountry: "GB" });
    const d = lead();
    expect(await dispatch(approved(d), { origin, now: t0, manual: true })).toMatchObject({ code: "settings_incomplete" });
  });
  test("a number suppressed in national format matches the E.164 number", async () => {
    saveSettings({ ...base, whatsappMode: "assisted", defaultCountry: "PK" });
    const l = lead({ phone: "0300 1234567" });
    await messagingPost({ op: "suppress", kind: "phone", value: "0300-1234567" }, origin);
    expect(suppressedBy(l)?.key).toBe("923001234567");
    expect(() => draft(l)).toThrow(/suppression/);
  });
  test("mark-sent is rejected outside assisted mode and for other channels", async () => {
    const l = lead();
    const id = approved(l); // mock mode
    expect(() => confirmSent(id, { origin, now: t0 })).toThrow(/Assisted WhatsApp mode is not active/);
  });
});

describe("cloud adapter (fake transport only)", () => {
  test("never activates by default, or when selected but not switched on", async () => {
    expect(adapterFor("whatsapp").id).toBe("mock");
    saveSettings({ ...base, whatsappMode: "cloud", whatsappTemplates: tpl });
    expect(adapterFor("whatsapp").id).toBe("mock");
    expect(whatsappStatus().warnings.join(" ")).toMatch(/not switched on/);
    const l = lead();
    await dispatch(approved(l), { origin, now: t0, manual: true });
    expect(calls).toHaveLength(0);
  });
  test("switching live needs cloud mode, a first template and explicit confirmation", () => {
    expect(() => saveSettings({ ...base, whatsappMode: "assisted", whatsappLive: true, confirmRealWhatsapp: true })).toThrow(/Choose Cloud API/);
    expect(() => saveSettings({ ...base, whatsappMode: "cloud", whatsappLive: true, confirmRealWhatsapp: true })).toThrow(/template/);
    expect(() => saveSettings({ ...base, whatsappMode: "cloud", whatsappLive: true, whatsappTemplates: tpl })).toThrow(/explicit confirmation/);
    expect(getSettings().whatsappLive).toBe(false);
    cloudOn();
    expect(getSettings().whatsappLive).toBe(true);
    // a later partial save keeps it on without asking again, switching off needs no confirmation
    saveSettings({ whatsappCap: 4 });
    expect(getSettings().whatsappLive).toBe(true);
    saveSettings({ whatsappLive: false });
    expect(getSettings().whatsappLive).toBe(false);
  });
  test("live without server credentials blocks, never falls back, and names only the variables", async () => {
    cloudOn();
    const l = lead();
    setOptIn(l.id, true, "asked on the phone", t0);
    const r = await dispatch(approved(l), { origin, now: t0, manual: true });
    expect(r).toMatchObject({ ok: false, code: "settings_incomplete" });
    expect(missingSettings("whatsapp").join(" ")).toMatch(/WHATSAPP_ACCESS_TOKEN/);
    expect(calls).toHaveLength(0);
    expect(mockOutbox()).toHaveLength(0);
  });
  test("opt-in gating: no consent, no call", async () => {
    cloudEnv();
    cloudOn();
    const l = lead();
    const id = approved(l);
    const r = await dispatch(id, { origin, now: t0, manual: true });
    expect(r).toMatchObject({ ok: false, code: "opt_in_required", retryable: false });
    expect(calls).toHaveLength(0);
    expect(getMessage(id).status).toBe("approved");
    expect(readLog({ messageId: id })[0].detail).toMatch(/opt_in_required/);
    // consent recorded → sends; withdrawing it blocks again
    setOptIn(l.id, true, "ticked box on their website form", t0);
    expect(hasOptIn(get(l.id))).toBe(true);
    const ok = await dispatch(id, { origin, now: t0, manual: true });
    expect(ok).toMatchObject({ ok: true, status: "sent", providerId: "wamid.TEST1" });
    expect(calls).toHaveLength(1);
    const l2 = lead();
    setOptIn(l2.id, true, "", t0);
    setOptIn(l2.id, false, "", t0);
    expect(await dispatch(approved(l2), { origin, now: t0, manual: true })).toMatchObject({ code: "opt_in_required" });
    expect(calls).toHaveLength(1);
  });
  test("a person who wrote first counts as opted in", async () => {
    cloudEnv();
    cloudOn();
    const l = lead();
    db()
      .prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(randomUUID(), l.id, "whatsapp", "reply", "", "Interested, call me", "replied", t0.toISOString());
    expect(hasOptIn(get(l.id))).toBe(true);
    expect((await dispatch(approved(l), { origin, now: t0, manual: true })).ok).toBe(true);
  });
  test("sends the approved template with the mapped parameters, to the right endpoint, with the token only in the header", async () => {
    cloudEnv();
    cloudOn();
    const l = lead({ phone: "07700 900456" });
    setOptIn(l.id, true, "", t0);
    const id = approved(l);
    const r = await dispatch(id, { origin, now: t0, manual: true });
    expect(r).toMatchObject({ ok: true, status: "sent" });
    const c = calls[0];
    expect(c.url).toBe("https://graph.facebook.com/v21.0/123456789012345/messages");
    expect((c.init.headers as Record<string, string>).Authorization).toBe("Bearer " + TOKEN);
    expect(c.body).toMatchObject({
      messaging_product: "whatsapp",
      to: "447700900456",
      type: "template",
      template: { name: "website_concept_intro", language: { code: "en_GB" } },
    });
    const params = (c.body.template as { components: { parameters: { text: string }[] }[] }).components[0].parameters.map((p) => p.text);
    expect(params).toEqual(["Alex", l.profile.name, `${origin}/p/${l.share!.token}`]);
    expect(JSON.stringify(c.body)).not.toContain(TOKEN);
    expect(getMessage(id)).toMatchObject({ status: "sent", provider: "whatsapp-cloud", provider_id: "wamid.TEST1" });
    expect(get(l.id).stage).toBe("Contacted");
    // follow-ups use their own template
    const f = createDraft({ leadId: l.id, channel: "whatsapp", templateId: "default-whatsapp-followup" }, { origin, now: t0 });
    approve([f.id], { origin, now: t0 });
    await dispatch(f.id, { origin, now: t0, manual: true });
    expect((calls[1].body.template as { name: string }).name).toBe("website_concept_followup");
  });
  test("missing template mapping and out-of-window free text are blocked before any call", async () => {
    cloudEnv();
    cloudOn({ whatsappTemplates: { first: tpl.first } });
    const l = lead();
    setOptIn(l.id, true, "", t0);
    const f = createDraft({ leadId: l.id, channel: "whatsapp", templateId: "default-whatsapp-followup" }, { origin, now: t0 });
    approve([f.id], { origin, now: t0 });
    expect(await dispatch(f.id, { origin, now: t0, manual: true })).toMatchObject({ code: "template_missing" });
    const manual = createDraft({ leadId: l.id, channel: "whatsapp", kind: "manual", body: "Quick question about your site" }, { origin, now: t0 });
    approve([manual.id], { origin, now: t0 });
    expect(await dispatch(manual.id, { origin, now: t0, manual: true })).toMatchObject({ code: "template_missing", reason: expect.stringMatching(/24 hours/) });
    // inside the 24 h window free text is allowed
    db()
      .prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(randomUUID(), l.id, "whatsapp", "reply", "", "Yes please", "replied", new Date(t0.getTime() - 3600_000).toISOString());
    expect((await dispatch(manual.id, { origin, now: t0, manual: true })).ok).toBe(true);
    expect(calls[0].body).toMatchObject({ type: "text", text: { body: "Quick question about your site" } });
    expect(calls).toHaveLength(1);
  });
  test("common guards run before the adapter: suppressed, capped, window", async () => {
    cloudEnv();
    cloudOn({ whatsappCap: 1 });
    const a = lead();
    setOptIn(a.id, true, "", t0);
    expect((await dispatch(approved(a), { origin, now: t0, manual: true })).ok).toBe(true);
    const b = lead();
    setOptIn(b.id, true, "", t0);
    const idB = approved(b);
    expect(await dispatch(idB, { origin, now: t0, manual: true })).toMatchObject({ code: "capped" });
    expect(await dispatch(idB, { origin, now: new Date("2026-06-11T03:00:00Z"), manual: true })).toMatchObject({ code: "outside_window" });
    const c = lead();
    setOptIn(c.id, true, "", t0);
    const idC = approved(c);
    const cc = get(c.id);
    suppressLead(cc, "stop", t0);
    save(cc);
    await dispatch(idC, { origin, now: t0, manual: true });
    expect(calls).toHaveLength(1);
  });
  test("API errors: permanent vs retryable, and the token never appears in errors, log or UI payloads", async () => {
    cloudEnv();
    cloudOn();
    const l = lead();
    setOptIn(l.id, true, "", t0);
    reply = () => Response.json({ error: { message: "Message undeliverable " + TOKEN, code: 131026 } }, { status: 400 });
    const id = approved(l);
    const r = await dispatch(id, { origin, now: t0, manual: true });
    expect(r).toMatchObject({ ok: false, code: "adapter_error", retryable: false });
    const m = getMessage(id);
    expect(m.status).toBe("failed");
    expect(m.error).toContain("131026");
    reply = () => Response.json({ error: { message: "rate limit", code: 80007 } }, { status: 429 });
    const l2 = lead();
    setOptIn(l2.id, true, "", t0);
    expect(await dispatch(approved(l2), { origin, now: t0, manual: true })).toMatchObject({ retryable: true });
    setWhatsappDeps({ fetch: (async () => { throw new Error("socket hang up " + TOKEN); }) as typeof fetch });
    const l3 = lead();
    setOptIn(l3.id, true, "", t0);
    expect(await dispatch(approved(l3), { origin, now: t0, manual: true })).toMatchObject({ ok: false, retryable: true });
    const everything = JSON.stringify([
      readLog({ limit: 500 }),
      db().prepare("SELECT * FROM messages").all(),
      db().prepare("SELECT * FROM studio_settings").all(),
      messagingGet(),
      await messagingPost({ op: "settings", whatsappCap: 7 }, origin),
      whatsappStatus(),
    ]);
    expect(everything).not.toContain(TOKEN);
    expect(everything).not.toContain("123456789012345");
  });
  test("payload shape", () => {
    expect(cloudPayload("447700900123", { kind: "template", name: "t", language: "en", params: [] })).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "447700900123",
      type: "template",
      template: { name: "t", language: { code: "en" } },
    });
  });
});

describe("API", () => {
  test("send in assisted mode returns the link; mark-sent records it; status exposes the mode but no secrets", async () => {
    saveSettings({ ...base, windowStart: 0, windowEnd: 24, whatsappMode: "assisted", defaultCountry: "GB" });
    const l = lead();
    const id = approved(l);
    const r = (await messagesPost({ op: "send", id }, origin)) as { result: { ok: boolean; status: string; url: string }; message: string };
    expect(r.result.status).toBe("awaiting_confirmation");
    expect(r.message).toMatch(/Press Send in WhatsApp/);
    const done = (await messagesPost({ op: "mark-sent", id }, origin)) as { message: string };
    expect(done.message).toBe("Marked as sent");
    expect(getMessage(id).status).toBe("sent");
    const st = messagingGet();
    expect(st.whatsapp).toMatchObject({ mode: "assisted", selected: "assisted", live: false });
    expect(JSON.stringify(st)).not.toMatch(/TOKEN|Bearer/);
  });
  test("opt-in operation validates and logs", async () => {
    const l = lead();
    await messagingPost({ op: "opt-in", leadId: l.id, optIn: true, note: "signed form" }, origin);
    expect(get(l.id).optIn?.note).toBe("signed form");
    await expect(messagingPost({ op: "opt-in", leadId: "nope", optIn: true }, origin)).rejects.toThrow();
    await messagingPost({ op: "opt-in", leadId: l.id, optIn: false }, origin);
    expect(get(l.id).optIn).toBeUndefined();
    expect(readLog({ limit: 20 }).map((x) => x.action)).toEqual(expect.arrayContaining(["opt_in", "opt_out"]));
  });
});
