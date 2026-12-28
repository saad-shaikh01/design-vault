import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { profile, type Lead } from "../lib/studio/model";
import { add, asset, closeDb, db, get, save, all } from "../lib/studio/store";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { saveSettings } from "../lib/studio/messaging/settings";
import { resetMockOutbox, setAdapters, type ChannelAdapter } from "../lib/studio/messaging/adapter";
import { approve, createDraft } from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { addSuppression, listSuppression } from "../lib/studio/messaging/suppression";
import { enroll } from "../lib/studio/sequences/enroll";
import { csv } from "../lib/studio/discovery";
import { record } from "../lib/studio/api/workspace";
import { ackChecklist, needsChecklist, requireChecklist } from "../lib/studio/compliance/checklist";
import { getConsent, saveConsent, consentHistory } from "../lib/studio/compliance/consent";
import { eraseLead, previewErase } from "../lib/studio/compliance/erase";
import { buildExport, exportPath, listExports, previewExport, writeExport, deleteExport } from "../lib/studio/compliance/export";
import { reapplyErasures } from "../lib/studio/compliance/reapply";
import { retentionPlan, runRetention } from "../lib/studio/compliance/retention";
import { getComplianceSettings, saveComplianceSettings } from "../lib/studio/compliance/settings";
import { screenProfile, screenProfiles, ledgerPath } from "../lib/studio/compliance/tombstone";
import { listAudit } from "../lib/studio/compliance/audit";
import { inQuietHours, ruleFor } from "../lib/studio/compliance/rules";
import { dncMatches } from "../lib/studio/compliance/dnc";
import { complianceOp, searchLeads } from "../lib/studio/compliance/api";

const dir = "exports/studio-p17-test-" + randomUUID();
const origin = "http://studio.test";
let n = 0;
const phoneFor = (i: number) => "+4478400000" + String(i).padStart(2, "0");

function lead(over: Record<string, unknown> = {}) {
  n++;
  const [id] = add([
    profile.parse({
      name: "Erasable Business " + n,
      industry: "Dental",
      city: "Leeds",
      contact: "Pat Example" + n,
      email: `pat${n}@erasable${n}.test`,
      phone: phoneFor(n),
      state: "Missing",
      source: "Google Maps",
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
const ready = () =>
  saveSettings({ sender: "Saad", postalAddress: "1 High St, Leeds", emailCap: 100, whatsappCap: 100, windowStart: 0, windowEnd: 24, timezone: "UTC", whatsappMode: "mock", fromEmail: "saad@studio.example" });
function capture(sent: { text: string }[] = []) {
  const make = (channel: "email" | "whatsapp"): ChannelAdapter => ({
    id: "mock",
    channel,
    validate: () => ({ ok: true }),
    async send(msg, ctx) {
      sent.push({ text: ctx.text });
      return { providerId: "prov-" + msg.id };
    },
  });
  setAdapters({ email: make("email"), whatsapp: make("whatsapp") });
  return sent;
}
const count = (t: string, where = "1", ...a: string[]) => (db().prepare(`SELECT count(*) n FROM ${t} WHERE ${where}`).get(...a) as { n: number }).n;

/** Every text value in every table (including FTS shadow tables), as one string. */
function dumpAll() {
  const out: string[] = [];
  const tables = db().prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
  for (const { name } of tables) {
    for (const row of db().prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[])
      out.push(JSON.stringify(row, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v)));
  }
  return out.join("\n");
}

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
  resetMockOutbox();
  ready();
  capture();
  saveComplianceSettings({});
});

test("migration 100 creates the compliance tables and a private key", () => {
  expect(latest).toBeGreaterThanOrEqual(100);
  expect(schemaVersion(db())).toBe(latest);
  for (const t of ["consent_records", "consent_log", "tombstones", "compliance_audit", "checklist_acks"])
    expect(count("sqlite_master", "name=?", t)).toBe(1);
  expect(db().prepare("SELECT value FROM studio_settings WHERE name='compliance_salt'").get()).toBeTruthy();
});

test("erasure removes the lead from every table and leaves only hashes", async () => {
  const target = lead();
  const other = lead();
  const secrets = [target.profile.email, target.profile.phone.replace("+", ""), target.profile.name, target.profile.contact];
  // data in every place a lead can leave traces
  const msg = createDraft({ leadId: target.id, channel: "email", kind: "manual", subject: "Hello Pat", body: "Hello " + target.profile.contact }, { origin, now: new Date() });
  approve([msg.id], { origin, now: new Date() });
  expect((await dispatch(msg.id, { origin, manual: true })).ok).toBe(true);
  createDraft({ leadId: target.id, channel: "whatsapp", kind: "manual", subject: "", body: "Draft for " + target.profile.name }, { origin, now: new Date() });
  record(target.id, "note", "Called " + target.profile.contact);
  db().prepare("INSERT INTO tasks(id,lead_id,due_at,title,done) VALUES(?,?,?,?,0)").run(randomUUID(), target.id, "2026-01-01", "Ring " + target.profile.contact);
  const assetId = asset(target.id, new TextEncoder().encode("file for " + target.profile.name));
  const t2 = get(target.id);
  t2.files = [{ id: assetId, name: "brief.txt" }];
  save(t2);
  enroll("default-demo-outreach", [target.id]);
  saveConsent(target.id, { source: "Contact form of " + target.profile.name, basis: "legitimate interest", jurisdiction: "UK" });
  db().prepare("INSERT INTO bounces(ts,email,kind,detail,lead_id,message_id) VALUES(?,?,?,?,?,?)").run(new Date().toISOString(), target.profile.email, "soft", "mailbox full", target.id, msg.id);
  db().prepare("INSERT INTO bounces(ts,email,kind,detail) VALUES(?,?,?,?)").run(new Date().toISOString(), target.profile.email, "hard", "no such user");
  db()
    .prepare("INSERT INTO inbox_unmatched(id,ts,source,channel,from_addr,subject,body) VALUES(?,?,?,?,?,?,?)")
    .run(randomUUID(), new Date().toISOString(), "imap", "email", target.profile.email.toUpperCase(), "Re: hi", "unmatched text");
  addSuppression("email", target.profile.email, "asked to stop");
  addSuppression("domain", "blocked-company.test", "company asked");
  db().prepare("INSERT OR IGNORE INTO counters(token,views,opens) VALUES(?,3,1)").run(target.share!.token);
  // a table added by a later phase: found through its lead_id column, erased without special code
  db().exec("CREATE TABLE IF NOT EXISTS p16_contacts(id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,name TEXT)");
  db().prepare("INSERT INTO p16_contacts VALUES(?,?,?)").run(randomUUID(), target.id, "Second contact of " + target.profile.name);
  db().prepare("INSERT INTO p16_contacts VALUES(?,?,?)").run(randomUUID(), other.id, "Keep me");
  const keep = { messages: count("messages", "lead_id=?", other.id), fts: count("leads_fts", "id=?", other.id) };
  expect(count("send_log", "lead_id=?", target.id)).toBeGreaterThan(0);
  expect(dumpAll()).toContain(target.profile.email);

  const preview = previewErase(target.id);
  expect(preview.total).toBeGreaterThan(10);
  expect(preview.counts.map((c) => c.table)).toEqual(expect.arrayContaining(["leads", "leads_index", "leads_fts", "messages", "activity", "assets", "tasks", "lead_sequences", "consent_records", "p16_contacts", "bounces", "inbox_unmatched", "counters", "send_log", "unsubscribe_tokens"]));
  expect(preview.backups.note).toMatch(/still contain/);
  expect(() => eraseLead(target.id, "wrong")).toThrow(/preview again/i);
  expect(count("leads", "id=?", target.id)).toBe(1);

  const r = eraseLead(target.id, preview.token);
  expect(r.tombstones).toBe(2);
  for (const [t, col] of [["leads", "id"], ["leads_index", "id"], ["leads_fts", "id"], ["messages", "lead_id"], ["activity", "lead_id"], ["assets", "lead"], ["tasks", "lead_id"], ["lead_sequences", "lead_id"], ["consent_records", "lead_id"], ["consent_log", "lead_id"], ["unsubscribe_tokens", "lead_id"], ["bounces", "lead_id"], ["send_log", "lead_id"], ["p16_contacts", "lead_id"]] as const)
    expect(count(t, `${col}=?`, target.id), t).toBe(0);
  expect(count("counters", "token=?", target.share!.token)).toBe(0);
  expect(count("bounces")).toBe(0);
  expect(count("inbox_unmatched")).toBe(0);
  // the only traces left are hashes: no name, email, phone, contact or text from the lead anywhere in the database
  const dump = dumpAll();
  for (const s of secrets) expect(dump, s).not.toContain(s);
  expect(dump).not.toContain("file for");
  expect(dump).not.toContain("Second contact");
  expect(count("tombstones")).toBe(2);
  expect(listSuppression().map((s) => s.key)).toEqual(["blocked-company.test"]);
  // other leads and the log guard are untouched
  expect(count("messages", "lead_id=?", other.id)).toBe(keep.messages);
  expect(count("leads_fts", "id=?", other.id)).toBe(keep.fts);
  expect(count("p16_contacts", "lead_id=?", other.id)).toBe(1);
  expect(() => db().prepare("DELETE FROM send_log").run()).toThrow(/append-only/);
  expect(() => db().prepare("UPDATE send_log SET detail='x'").run()).toThrow(/append-only/);
  expect(() => get(target.id)).toThrow();
  // audit: counts only
  const a = listAudit().find((x) => x.action === "erase")!;
  for (const s of secrets) expect(JSON.stringify(a)).not.toContain(s);
  expect(JSON.parse(a.detail).rows).toBeGreaterThan(10);
  expect(() => db().prepare("DELETE FROM compliance_audit").run()).toThrow(/append-only/);
});

test("a changed lead needs a fresh preview before it can be erased", () => {
  const l = lead();
  const p = previewErase(l.id);
  record(l.id, "note", "something new happened");
  expect(() => eraseLead(l.id, p.token)).toThrow(/preview again/i);
  expect(() => eraseLead(l.id, previewErase(l.id).token)).not.toThrow();
});

test("an erased person is never added again, in any spelling, and import/discovery report it", () => {
  saveSettings({ defaultCountry: "GB" });
  const l = lead({ email: "Jordan.Doe@Mixed.test", phone: "07700 900123" });
  eraseLead(l.id, previewErase(l.id).token);
  const before = all().length;
  const same = profile.parse({ name: "Totally Different Name", email: "jordan.doe@mixed.TEST" });
  const phoneOnly = profile.parse({ name: "Another", phone: "07700 900123" });
  const e164 = profile.parse({ name: "Another again", phone: "+44 7700 900123" });
  const fresh = profile.parse({ name: "Someone Else", email: "someone@else.test" });
  expect(screenProfile(same)).toMatchObject({ ok: false, reason: "erased" });
  expect(screenProfile(phoneOnly).ok).toBe(false);
  expect(screenProfile(e164).ok).toBe(false);
  expect(screenProfiles([same, fresh, phoneOnly])).toHaveLength(2);
  expect(add([same, phoneOnly, e164, fresh])).toHaveLength(1);
  expect(all().length).toBe(before + 1);
  // CSV import path
  const rows = csv("name,email\nCsv Person,jordan.doe@mixed.test\nCsv Fresh,csvfresh@else.test");
  expect(add(rows)).toHaveLength(1);
  saveSettings({ defaultCountry: "" });
});

test("do-not-contact entries are checked on add and listed against existing leads", () => {
  const keep = lead();
  addSuppression("domain", "dnc-company.test", "asked");
  addSuppression("email", "dnc-person@elsewhere.test", "asked");
  addSuppression("phone", "+44 7700 900777", "asked");
  expect(screenProfile(profile.parse({ name: "At Company", email: "x@dnc-company.test" }))).toMatchObject({ ok: false, reason: "do_not_contact" });
  expect(screenProfile(profile.parse({ name: "Person", email: "DNC-person@elsewhere.test" })).ok).toBe(false);
  expect(screenProfile(profile.parse({ name: "Phone", phone: "07700 900777" })).ok).toBe(true); // national format needs a default country
  saveSettings({ defaultCountry: "GB" });
  expect(screenProfile(profile.parse({ name: "Phone", phone: "07700 900777" })).ok).toBe(false);
  expect(add([profile.parse({ name: "Blocked Co", email: "info@dnc-company.test" })])).toHaveLength(0);
  addSuppression("email", keep.profile.email, "late request");
  expect(dncMatches().leads.some((x) => x.id === keep.id)).toBe(true);
  saveSettings({ defaultCountry: "" });
});

test("consent record: defaults from the lead, saved, logged, validated", () => {
  const l = lead({ source: "Yell directory" });
  const d = getConsent(l.id);
  expect(d).toMatchObject({ recorded: false, source: "Yell directory", basis: "" });
  const saved = saveConsent(l.id, { source: "Yell directory listing, public business email", basis: "Legitimate interest (owner's note)", basisNote: "Checked on 1 June", jurisdiction: "UK", collectedAt: "2026-06-01" });
  expect(saved).toMatchObject({ recorded: true, basis: expect.stringContaining("Legitimate") });
  expect(() => saveConsent(l.id, { collectedAt: "not a date" })).toThrow(/YYYY-MM-DD/);
  expect(consentHistory(l.id).map((e) => e.event)).toContain("recorded");
  expect(() => saveConsent("missing-lead", {})).toThrow();
});

test("export: preview first, contents complete, tokens withheld, private file, audit without personal data", async () => {
  const l = lead();
  const m = createDraft({ leadId: l.id, channel: "email", kind: "manual", subject: "Hi", body: "Body for " + l.profile.contact }, { origin, now: new Date() });
  approve([m.id], { origin, now: new Date() });
  await dispatch(m.id, { origin, manual: true });
  record(l.id, "note", "Spoke to them");
  const a = asset(l.id, new TextEncoder().encode("hello file"));
  const l2 = get(l.id);
  l2.files = [{ id: a, name: "notes.txt" }];
  save(l2);
  saveConsent(l.id, { basis: "consent", source: "web form" });

  const pv = previewExport(l.id);
  expect(pv.tables.find((t) => t.table === "messages")!.rows).toBe(1);
  expect(pv.files).toMatchObject({ count: 1, embedded: true });
  expect(listExports()).toHaveLength(0); // a preview writes nothing

  const data = buildExport(l.id);
  expect(data.lead.profile).toMatchObject({ email: l.profile.email, phone: l.profile.phone, name: l.profile.name });
  expect(data.tables.messages).toHaveLength(1);
  expect(data.tables.activity.length).toBeGreaterThan(0);
  expect(data.consent).toMatchObject({ basis: "consent" });
  expect(data.deliveryLog.length).toBeGreaterThan(0);
  expect(data.files[0]).toMatchObject({ name: "notes.txt", base64: Buffer.from("hello file").toString("base64") });
  const text = JSON.stringify(data);
  expect(text).not.toContain(l.share!.token);
  expect(data.tables.unsubscribe_tokens?.[0]).not.toHaveProperty("token");

  const info = writeExport(l.id);
  const file = exportPath(info.name);
  expect(file).toContain(join(dir, "exports"));
  expect(JSON.parse(readFileSync(file, "utf8")).lead.profile.email).toBe(l.profile.email);
  if (process.platform !== "win32") expect(statSync(file).mode & 0o077).toBe(0);
  expect(listExports().map((e) => e.name)).toContain(info.name);
  const au = JSON.stringify(listAudit().filter((x) => x.action === "export"));
  expect(au).not.toContain(l.profile.email);
  expect(au).not.toContain(l.profile.name);
  expect(() => exportPath("../studio.sqlite")).toThrow(/Unknown export/);
  expect(() => exportPath("lead-export-aaaaaaaaaaaa-20200101T000000Z.json")).toThrow(/not found/);
  deleteExport(info.name);
  expect(existsSync(file)).toBe(false);
});

test("retention: dry run by default, lost leads only, open task keeps a lead, confirmed run erases", () => {
  const now = new Date("2026-06-30T00:00:00Z");
  const old = "2026-01-01T00:00:00.000Z";
  const mk = (stage: Lead["stage"], at: string) => {
    const l = lead();
    const x = get(l.id);
    x.stage = stage;
    x.events = [{ date: at, text: "last touch" }];
    save(x);
    db().prepare("UPDATE leads_index SET last_activity=?,updated_at=? WHERE id=?").run(at, at, l.id);
    return l.id;
  };
  const lostOld = mk("Lost", old);
  const lostRecent = mk("Lost", "2026-06-20T00:00:00.000Z");
  const lostWithTask = mk("Lost", old);
  const activeOld = mk("Contacted", old);
  db().prepare("INSERT INTO tasks(id,lead_id,due_at,title,done) VALUES(?,?,?,?,0)").run(randomUUID(), lostWithTask, "2026-07-01", "call back");

  expect(retentionPlan(now).enabled).toBe(false); // off by default
  expect(() => runRetention("x", now)).toThrow(/off/i);
  expect(() => saveComplianceSettings({ retentionDays: 10 })).toThrow(/30/);
  saveComplianceSettings({ retentionDays: 90 });
  const plan = retentionPlan(now);
  expect(plan.candidates.map((c) => c.id)).toEqual([lostOld]);
  expect(plan.skippedOpenTasks).toBe(1);
  expect(count("leads", "id=?", lostOld)).toBe(1); // planning deleted nothing
  expect(() => runRetention("stale-token", now)).toThrow(/preview again/i);
  const r = runRetention(plan.token, now);
  expect(r).toMatchObject({ erased: 1, failed: [] });
  expect(count("leads", "id=?", lostOld)).toBe(0);
  for (const keepId of [lostRecent, lostWithTask, activeOld]) expect(count("leads", "id=?", keepId)).toBe(1);
  expect(listAudit().some((a) => a.action === "retention")).toBe(true);
});

test("quiet hours block a send and defer it, and the footer preset is added", async () => {
  saveComplianceSettings({
    rules: [{ id: "uk", label: "UK", dial: "44", timezone: "UTC", quietStart: 20, quietEnd: 8, footer: "Registered in England. Reply STOP to opt out.", note: "mine" }],
    defaultFooter: "Default footer line",
  });
  const sent = capture();
  const l = lead();
  expect(ruleFor(l)?.id).toBe("uk");
  expect(inQuietHours(new Date("2026-06-10T22:00:00Z"), ruleFor(l)!)).toBe(true);
  expect(inQuietHours(new Date("2026-06-10T07:59:00Z"), ruleFor(l)!)).toBe(true);
  expect(inQuietHours(new Date("2026-06-10T12:00:00Z"), ruleFor(l)!)).toBe(false);
  const night = new Date("2026-06-10T22:00:00Z");
  const m = createDraft({ leadId: l.id, channel: "email", kind: "manual", subject: "Hi", body: "Hello" }, { origin, now: night });
  approve([m.id], { origin, now: night });
  const blocked = await dispatch(m.id, { origin, now: night, manual: true });
  expect(blocked).toMatchObject({ ok: false, code: "quiet_hours", retryable: true });
  expect(sent).toHaveLength(0);
  const day = new Date("2026-06-11T10:00:00Z");
  const ok = await dispatch(m.id, { origin, now: day, manual: true });
  expect(ok.ok).toBe(true);
  expect(sent[0].text).toContain("Registered in England. Reply STOP to opt out.");
  // a lead with no matching rule gets the default footer and no quiet hours
  const nomatch = lead({ phone: "+1 415 555 0100" });
  expect(ruleFor(nomatch)).toBeUndefined();
  const m2 = createDraft({ leadId: nomatch.id, channel: "email", kind: "manual", subject: "Hi", body: "Hello" }, { origin, now: night });
  approve([m2.id], { origin, now: night });
  expect((await dispatch(m2.id, { origin, now: night, manual: true })).ok).toBe(true);
  expect(sent[1].text).toContain("Default footer line");
  expect(() => saveComplianceSettings({ rules: [{ id: "a", label: "x", dial: "4x", timezone: "UTC", quietStart: 1, quietEnd: 2 }] })).toThrow();
  expect(() => saveComplianceSettings({ rules: [{ id: "a", label: "x", dial: "44", timezone: "Mars/Base", quietStart: 1, quietEnd: 2 }] })).toThrow(/time zone/i);
});

test("pre-send checklist: optional by default, then enforced on the server until acknowledged", () => {
  expect(needsChecklist("seq-x")).toBe(false);
  expect(() => requireChecklist("seq-x", undefined)).not.toThrow();
  saveComplianceSettings({ requireChecklist: true });
  expect(needsChecklist("seq-x")).toBe(true);
  expect(() => requireChecklist("seq-x", undefined)).toThrow(/every item/i);
  expect(() => requireChecklist("seq-x", [true, true])).toThrow(/every item/i);
  expect(() => ackChecklist("seq-x", [true, true, true, true, true, false])).toThrow();
  requireChecklist("seq-x", [true, true, true, true, true, true]);
  expect(needsChecklist("seq-x")).toBe(false); // only the first batch of each sequence
  expect(needsChecklist("seq-y")).toBe(true);
});

test("ledger: erasures are recorded as hashes and re-applied after an older backup comes back", () => {
  const l = lead({ email: "ledger.person@back.test" });
  const profileCopy = { ...l.profile };
  eraseLead(l.id, previewErase(l.id).token);
  const ledger = readFileSync(ledgerPath(), "utf8");
  expect(ledger).not.toContain("ledger.person");
  expect(ledger).not.toContain(profileCopy.name);
  // simulate a restored older database: the person and the tombstones are back/missing
  db().exec("DELETE FROM tombstones");
  add([profileCopy as never]);
  expect(count("leads", "lower(json_extract(body,'$.profile.email'))=?", "ledger.person@back.test")).toBe(1);
  const dry = reapplyErasures();
  expect(dry).toMatchObject({ dryRun: true, matches: 1, erased: 0 });
  expect(count("leads", "lower(json_extract(body,'$.profile.email'))=?", "ledger.person@back.test")).toBe(1);
  const done = reapplyErasures({ confirm: true });
  expect(done.erased).toBe(1);
  expect(count("leads", "lower(json_extract(body,'$.profile.email'))=?", "ledger.person@back.test")).toBe(0);
  expect(screenProfile(profile.parse({ name: "x", email: "ledger.person@back.test" })).ok).toBe(false);
});

test("API layer: erase and export need a confirmed preview, search finds leads", () => {
  const l = lead({ name: "Searchable Dentist Zed" });
  expect(searchLeads("searchable dentist")[0].id).toBe(l.id);
  const p = complianceOp({ op: "erase", leadId: l.id }) as unknown as { preview: { token: string } };
  expect(count("leads", "id=?", l.id)).toBe(1);
  expect(() => complianceOp({ op: "erase", leadId: l.id, confirm: true, token: "nope" })).toThrow();
  const x = complianceOp({ op: "export", leadId: l.id }) as unknown as { created?: unknown; preview: unknown };
  expect(x.created).toBeUndefined();
  expect(listExports().filter((e) => e.name.includes("-"))).toBeDefined();
  complianceOp({ op: "erase", leadId: l.id, confirm: true, token: p.preview.token });
  expect(count("leads", "id=?", l.id)).toBe(0);
  expect(() => complianceOp({ op: "unknown" })).toThrow();
  expect(getComplianceSettings().retentionDays).toBe(0);
  writeFileSync(join(dir, "marker"), "");
  mkdirSync(join(dir, "exports"), { recursive: true });
});
