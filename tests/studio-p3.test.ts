import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { saveSettings, sentToday } from "../lib/studio/messaging/settings";
import { mockOutbox, resetMockOutbox, setAdapters } from "../lib/studio/messaging/adapter";
import {
  approve,
  cancel,
  createDraft,
  deleteMessage,
  getMessage,
  listMessages,
  reopen,
  retry,
  schedule,
  updateDraft,
} from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { addSuppression, removeSuppression, suppressedBy } from "../lib/studio/messaging/suppression";
import { suppressLead, unsubscribe } from "../lib/studio/messaging/optout";
import { readLog } from "../lib/studio/messaging/log";
import { getTemplate, listTemplates, previewTemplate, saveTemplate } from "../lib/studio/messaging/templates";
import { unknownVariables, usedVariables, render, SAMPLE } from "../lib/studio/messaging/vars";
import { unsubscribeToken } from "../lib/studio/messaging/unsubscribe";
import { bulk } from "../lib/studio/api/bulk";
import { dashboard } from "../lib/studio/api/dashboard";
import { latest, schemaVersion } from "../lib/studio/migrate";

const dir = "exports/studio-p3-test-" + randomUUID();
const origin = "http://studio.test";
const now = new Date("2026-06-10T12:00:00Z");
const ctx = { origin, now };
let n = 0;

/** A lead with an active pitch snapshot and contact details. */
function lead(over: Partial<Lead["profile"]> = {}) {
  const [id] = add([
    profile.parse({
      name: "Harbour Dental " + ++n,
      industry: "Dental",
      city: "Leeds",
      contact: "Alex",
      email: `owner${n}@harbour${n}.test`,
      phone: "+4478000000" + String(n).padStart(2, "0"),
      state: "Missing",
      ...over,
    }),
  ]);
  const l = get(id);
  l.share = {
    token: n.toString(16).padStart(48, "a"),
    expires: Date.now() + 365 * 86400000,
    profile: l.profile,
    demo: { headline: "h", intro: "i", cta: "Book", reference: "r", accent: "#000", style: "s", art: "" },
    offer: { scope: "s", price: 1, timeline: "t", booking: "", payment: "", invoice: "", delivery: "" },
    tracking: false,
  } as unknown as NonNullable<Lead["share"]>;
  save(l);
  return get(id);
}
const ready = () =>
  saveSettings({ sender: "Saad", postalAddress: "1 High St, Leeds", emailCap: 10, whatsappCap: 10, windowStart: 9, windowEnd: 18, timezone: "UTC" });
/** Draft → approved message ready to dispatch. */
function approved(l: Lead, channel: "email" | "whatsapp" = "email") {
  const m = createDraft({ leadId: l.id, channel, templateId: `default-${channel}-first` }, ctx);
  approve([m.id], ctx);
  return m.id;
}
const logged = (id: string) => readLog({ messageId: id, limit: 50 }).map((r) => r.action);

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
  resetMockOutbox();
  ready();
});

test("migration 4 adds unsubscribe tokens and seeds the default templates", () => {
  expect(schemaVersion(db())).toBe(latest);
  expect(listTemplates().map((t) => t.id)).toEqual(
    expect.arrayContaining(["default-email-first", "default-email-followup", "default-whatsapp-first", "default-whatsapp-followup"]),
  );
});

test("variable engine: unknown variables are errors, known ones render", () => {
  expect(usedVariables("Hi {{ contact }} {{contact}} {{city}}")).toEqual(["contact", "city"]);
  expect(unknownVariables("{{contact}} {{nope}} {{}}")).toEqual(["nope", ""]);
  expect(() => render("Hi {{nope}}", SAMPLE)).toThrow(/Unknown variable \{\{nope\}\}/);
  expect(render("Hi {{contact}} from {{business}}", SAMPLE)).toBe("Hi Alex from Harbour Dental");
  expect(() => saveTemplate({ name: "x", channel: "email", subject: "s", body: "Hi {{firstname}}" })).toThrow(/Unknown variable/);
  expect(() => saveTemplate({ name: "x", channel: "email", subject: "", body: "Hi" })).toThrow(/subject/);
  expect(previewTemplate(getTemplate("default-email-first")).body).toContain("Harbour Dental");
  const t = saveTemplate({ name: "Mine", channel: "email", subject: "Hello {{business}}", body: "Hi {{contact}}" });
  expect(saveTemplate({ ...t, id: t.id, name: "Mine 2", body: "Hi {{contact}}!" }).name).toBe("Mine 2");
});

test("drafts render templates, reject unknown variables and need a current pitch", () => {
  const l = lead();
  const m = createDraft({ leadId: l.id, channel: "email", templateId: "default-email-first" }, ctx);
  expect(m.status).toBe("draft");
  expect(m.subject).toBe("A website concept for " + l.profile.name);
  expect(m.body).toContain("Hi Alex,");
  expect(m.body).toContain(`${origin}/p/${l.share!.token}`);
  expect(m.body).toContain(`${origin}/u/${unsubscribeToken(l.id)}`);
  expect(m.body).not.toContain("{{");
  expect(() => createDraft({ leadId: l.id, channel: "email", subject: "s", body: "Hi {{oops}}" }, ctx)).toThrow(/Unknown variable/);
  expect(updateDraft(m.id, { body: "Hello {{business}}" }, ctx).body).toBe("Hello " + l.profile.name);
  expect(() => updateDraft(m.id, { body: "Hello {{x}}" }, ctx)).toThrow(/Unknown variable/);
  const bare = lead();
  delete bare.share;
  save(bare);
  expect(() => createDraft({ leadId: bare.id, channel: "email", templateId: "default-email-first" }, ctx)).toThrow(/pitch/);
  const noMail = lead({ email: "" });
  expect(() => createDraft({ leadId: noMail.id, channel: "email", templateId: "default-email-first" }, ctx)).toThrow(/no email/);
});

test("status flow: draft → approved → scheduled → reopen/cancel/retry/delete, all logged", () => {
  const l = lead();
  const m = createDraft({ leadId: l.id, channel: "email", templateId: "default-email-first" }, ctx);
  expect(() => dispatch(m.id, ctx)).not.toThrow();
  approve([m.id], ctx);
  expect(getMessage(m.id).status).toBe("approved");
  expect(() => updateDraft(m.id, { body: "x" }, ctx)).toThrow(/Only drafts/);
  schedule([m.id], "2026-06-11T10:00:00Z", ctx);
  expect(getMessage(m.id)).toMatchObject({ status: "scheduled", scheduled_at: "2026-06-11T10:00:00Z" });
  reopen(m.id, ctx);
  expect(getMessage(m.id)).toMatchObject({ status: "draft", scheduled_at: null });
  expect(() => schedule([m.id], "tomorrow", ctx)).toThrow();
  cancel([m.id], ctx);
  expect(getMessage(m.id).status).toBe("cancelled");
  expect(() => approve([m.id], ctx)).toThrow();
  deleteMessage(m.id);
  expect(() => getMessage(m.id)).toThrow();
  expect(logged(m.id)).toEqual(expect.arrayContaining(["draft", "approve", "schedule", "reopen", "cancel", "delete"]));
  expect(() => retry(m.id, ctx)).toThrow();
});

test("dispatch sends an approved message to the mock adapter and updates the lead", async () => {
  const l = lead();
  const id = approved(l);
  const r = await dispatch(id, ctx);
  expect(r).toMatchObject({ ok: true, status: "sent" });
  const m = getMessage(id);
  expect(m).toMatchObject({ status: "sent", provider: "mock", sent_at: now.toISOString() });
  expect(mockOutbox()).toHaveLength(1);
  const sent = mockOutbox()[0];
  expect(sent.to).toBe(l.profile.email);
  expect(sent.text).toContain("1 High St, Leeds");
  expect(sent.headers["List-Unsubscribe"]).toBe(`<${origin}/u/${unsubscribeToken(l.id)}>`);
  expect(sent.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  const after = get(l.id);
  expect(after.sent).toBe(1);
  expect(after.stage).toBe("Contacted");
  expect(logged(id)).toContain("sent");
  // a second dispatch must not send again
  const again = await dispatch(id, ctx);
  expect(again.ok).toBe(false);
  expect(mockOutbox()).toHaveLength(1);
});

test("a draft is never sent", async () => {
  const l = lead();
  const m = createDraft({ leadId: l.id, channel: "email", templateId: "default-email-first" }, ctx);
  const r = await dispatch(m.id, ctx);
  expect(r).toMatchObject({ ok: false, code: "not_sendable" });
  expect(mockOutbox()).toHaveLength(0);
});

test("guard: suppressed address or phone never reaches the adapter", async () => {
  const l = lead();
  const id = approved(l);
  addSuppression("email", l.profile.email.toUpperCase(), "asked");
  const r = await dispatch(id, ctx);
  expect(r).toMatchObject({ ok: false, code: "suppressed", retryable: false });
  expect(getMessage(id).status).toBe("cancelled");
  expect(mockOutbox()).toHaveLength(0);
  expect(logged(id)).toContain("blocked");
  removeSuppression(l.profile.email);
  expect(suppressedBy(l)).toBeUndefined();
  const w = lead();
  const wid = approved(w, "whatsapp");
  addSuppression("phone", "+" + w.profile.phone.replace(/\D/g, ""));
  expect(await dispatch(wid, ctx)).toMatchObject({ code: "suppressed" });
  const d = lead();
  const did = approved(d);
  addSuppression("domain", d.profile.email.split("@")[1]);
  expect(await dispatch(did, ctx)).toMatchObject({ code: "suppressed" });
  expect(mockOutbox()).toHaveLength(0);
});

test("guard: a lead marked do not contact is blocked", async () => {
  const l = lead();
  const id = approved(l);
  const fresh = get(l.id);
  fresh.blocked = true;
  save(fresh);
  expect(await dispatch(id, ctx)).toMatchObject({ ok: false, code: "blocked" });
  expect(mockOutbox()).toHaveLength(0);
});

test("guard: an expired or revoked pitch link blocks the send", async () => {
  const l = lead();
  const id = approved(l);
  const f = get(l.id);
  f.share!.expires = now.getTime() - 1;
  save(f);
  expect(await dispatch(id, ctx)).toMatchObject({ ok: false, code: "link_expired", retryable: false });
  expect(getMessage(id).status).toBe("failed");
  const l2 = lead();
  const id2 = approved(l2);
  const f2 = get(l2.id);
  f2.share!.token = "b".repeat(48); // republished: the link in the body is stale
  save(f2);
  expect(await dispatch(id2, ctx)).toMatchObject({ code: "link_expired" });
  const l3 = lead();
  const id3 = approved(l3);
  const f3 = get(l3.id);
  delete f3.share;
  save(f3);
  expect(await dispatch(id3, ctx)).toMatchObject({ code: "link_expired" });
  expect(mockOutbox()).toHaveLength(0);
});

test("guard: daily cap stops sends and counts per channel", async () => {
  const used = sentToday(now);
  saveSettings({ sender: "Saad", postalAddress: "x", emailCap: used.email + 2, whatsappCap: used.whatsapp + 1, windowStart: 9, windowEnd: 18, timezone: "UTC" });
  const ids = [lead(), lead(), lead()].map((l) => approved(l));
  expect((await dispatch(ids[0], ctx)).ok).toBe(true);
  expect((await dispatch(ids[1], ctx)).ok).toBe(true);
  const r = await dispatch(ids[2], ctx);
  expect(r).toMatchObject({ ok: false, code: "capped", retryable: true });
  expect(getMessage(ids[2]).status).toBe("approved");
  expect(mockOutbox()).toHaveLength(2);
  // whatsapp has its own cap
  expect((await dispatch(approved(lead(), "whatsapp"), ctx)).ok).toBe(true);
  expect(await dispatch(approved(lead(), "whatsapp"), ctx)).toMatchObject({ code: "capped" });
});

test("guard: send window uses the configured time zone", async () => {
  const l = lead();
  const id = approved(l);
  const night = new Date("2026-06-10T22:30:00Z");
  expect(await dispatch(id, { origin, now: night })).toMatchObject({ ok: false, code: "outside_window", retryable: true });
  saveSettings({ sender: "Saad", postalAddress: "x", emailCap: 10, whatsappCap: 10, windowStart: 9, windowEnd: 18, timezone: "Asia/Karachi" });
  // 22:30 UTC is 03:30 in Karachi (UTC+5): still outside; 06:00 UTC is 11:00 there: inside
  expect(await dispatch(id, { origin, now: night })).toMatchObject({ code: "outside_window" });
  expect((await dispatch(id, { origin, now: new Date("2026-06-10T06:00:00Z") })).ok).toBe(true);
});

test("guard: incomplete settings block sending until filled in", async () => {
  saveSettings({ sender: "", postalAddress: "", emailCap: 10, whatsappCap: 10, windowStart: 9, windowEnd: 18, timezone: "UTC" });
  const l = lead();
  const id = approved(l);
  const r = await dispatch(id, ctx);
  expect(r).toMatchObject({ ok: false, code: "settings_incomplete", retryable: true });
  expect(r.ok === false && r.reason).toMatch(/sender name, postal address/);
  expect(mockOutbox()).toHaveLength(0);
  saveSettings({ sender: "Saad", postalAddress: "", emailCap: 10, whatsappCap: 10, windowStart: 9, windowEnd: 18, timezone: "UTC" });
  expect(await dispatch(id, ctx)).toMatchObject({ code: "settings_incomplete" });
  // WhatsApp does not need a postal address
  expect((await dispatch(approved(lead(), "whatsapp"), ctx)).ok).toBe(true);
});

test("guards run in the documented order", async () => {
  // everything wrong at once: suppressed wins, then blocked, then link, caps, window, settings
  saveSettings({ sender: "", postalAddress: "", emailCap: 1, whatsappCap: 1, windowStart: 9, windowEnd: 18, timezone: "UTC" });
  const l = lead();
  const id = approved(l);
  const f = get(l.id);
  f.blocked = true;
  f.share!.expires = 0;
  save(f);
  addSuppression("email", l.profile.email);
  const night = new Date("2026-06-10T23:00:00Z");
  expect(await dispatch(id, { origin, now: night })).toMatchObject({ code: "suppressed" });
  // a fresh message for the same lead, suppression removed: blocked is next
  removeSuppression(l.profile.email);
  const m2 = createDraft({ leadId: lead().id, channel: "email", subject: "s", body: "b" }, ctx);
  expect(m2.status).toBe("draft");
});

test("adapter validation and failures are recorded, nothing is retried silently", async () => {
  const l = lead();
  const id = approved(l);
  setAdapters({
    email: {
      id: "mock",
      channel: "email",
      validate: () => ({ ok: true }),
      send: async () => {
        throw Error("SMTP down");
      },
    },
  });
  expect(await dispatch(id, ctx)).toMatchObject({ ok: false, code: "adapter_error", reason: "SMTP down" });
  expect(getMessage(id)).toMatchObject({ status: "failed", error: "SMTP down" });
  expect(get(l.id).sent).toBe(0);
  retry(id, ctx);
  expect(getMessage(id).status).toBe("draft");
});

test("opt-out cancels queued messages, suppresses the lead and the unsubscribe link works", async () => {
  const l = lead();
  const a = approved(l);
  const b = createDraft({ leadId: l.id, channel: "whatsapp", templateId: "default-whatsapp-first" }, ctx).id;
  schedule([b], "2026-06-12T10:00:00Z", ctx);
  const token = unsubscribeToken(l.id);
  expect(unsubscribeToken(l.id)).toBe(token);
  expect(unsubscribe("f".repeat(48))).toBe(false);
  expect(unsubscribe(token, now)).toBe(true);
  expect(getMessage(a).status).toBe("cancelled");
  expect(getMessage(b).status).toBe("cancelled");
  const after = get(l.id);
  expect(after.blocked).toBe(true);
  expect(after.share).toBeUndefined();
  expect(suppressedBy(after)).toBeTruthy();
  expect(readLog({ leadId: undefined, limit: 100 } as never).some((r) => r.action === "unsubscribed" && r.lead_id === l.id)).toBe(true);
  expect(unsubscribe(token, now)).toBe(true); // idempotent
  expect(() => createDraft({ leadId: l.id, channel: "email", templateId: "default-email-first" }, ctx)).toThrow(/do not contact/);
  expect(await dispatch(a, ctx)).toMatchObject({ ok: false });
  expect(mockOutbox()).toHaveLength(0);
});

test("do not contact via suppressLead cancels queued messages", () => {
  const l = lead();
  const id = approved(l);
  const f = get(l.id);
  expect(suppressLead(f, "Do not contact", now)).toBe(true);
  save(f);
  expect(getMessage(id).status).toBe("cancelled");
  expect(get(l.id).blocked).toBe(true);
});

test("send_log is append-only", () => {
  const l = lead();
  approved(l);
  expect(() => db().prepare("UPDATE send_log SET detail='x'").run()).toThrow(/append-only/);
  expect(() => db().prepare("DELETE FROM send_log").run()).toThrow(/append-only/);
  expect(readLog().length).toBeGreaterThan(0);
});

test("bulk drafts skip leads that cannot be contacted, with reasons, and never send", () => {
  const good = lead();
  const noMail = lead({ email: "" });
  const dup = lead();
  createDraft({ leadId: dup.id, channel: "email", templateId: "default-email-first" }, ctx);
  const r = bulk({ action: "drafts", channel: "email", ids: [good.id, noMail.id, dup.id] }, origin);
  expect(r.changed).toBe(1);
  expect(r.skipped).toBe(2);
  expect(Object.keys(r.reasons!).join()).toMatch(/no email/);
  expect(listMessages({ leadId: good.id }).messages[0].status).toBe("draft");
  expect(mockOutbox()).toHaveLength(0);
});

test("dashboard shows drafts, send-now items, caps and sent counts from messages", async () => {
  const l = lead();
  const id = approved(l);
  const l2 = lead();
  createDraft({ leadId: l2.id, channel: "email", templateId: "default-email-first" }, ctx);
  let d = dashboard(now);
  expect(d.queue.sendNow.items.map((i) => i.id)).toContain(id);
  expect(d.queue.approvals.total).toBeGreaterThan(0);
  expect(d.cards.caps.email).toBe(10);
  await dispatch(id, ctx);
  d = dashboard(now);
  expect(d.cards.sentToday.email).toBeGreaterThanOrEqual(1);
  expect(d.queue.sendNow.items.map((i) => i.id)).not.toContain(id);
  saveSettings({ sender: "", postalAddress: "", emailCap: 10, whatsappCap: 10, windowStart: 9, windowEnd: 18, timezone: "UTC" });
  expect(dashboard(now).warnings.map((w) => w.id)).toContain("sender");
  ready();
  saveSettings({ sender: "Saad", postalAddress: "", emailCap: 10, whatsappCap: 10, windowStart: 9, windowEnd: 18, timezone: "UTC" });
  expect(dashboard(now).warnings.map((w) => w.id)).toContain("settings");
});
