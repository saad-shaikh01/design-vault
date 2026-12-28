import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";
const { DatabaseSync } = (await import("node:module")).createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save, all } from "../lib/studio/store";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { saveSettings } from "../lib/studio/messaging/settings";
import { resetMockOutbox, setAdapters, type ChannelAdapter } from "../lib/studio/messaging/adapter";
import { approve, createDraft } from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { addSuppression, listSuppression } from "../lib/studio/messaging/suppression";
import { logReply, ingestInbound } from "../lib/studio/inbox/intake";
import { analytics, analyticsCsv, parseRange, rangeStart } from "../lib/studio/analytics/metrics";
import {
  backupDir,
  backupPath,
  createBackup,
  listBackups,
  restoreFrom,
  validName,
  verifyBackup,
  verifyFile,
} from "../lib/studio/backup/backup";
import { importSuppression, parseCsv, suppressionCsv } from "../lib/studio/backup/suppression-csv";

const dir = "exports/studio-p8-test-" + randomUUID();
const origin = "http://studio.test";
const t0 = new Date("2026-06-10T12:00:00Z");
let n = 0;

function lead(industry = "Dental", stage: Lead["stage"] = "Contacted") {
  const [id] = add([
    profile.parse({
      name: "Metric Business " + ++n,
      industry,
      city: "Leeds",
      contact: "Alex",
      email: `owner${n}@metric${n}.test`,
      phone: "+4478300000" + String(n).padStart(2, "0"),
      state: "Missing",
    }),
  ]);
  const l = get(id);
  l.stage = stage;
  save(l);
  return get(id);
}
const ready = () =>
  saveSettings({ sender: "Saad", postalAddress: "1 High St, Leeds", emailCap: 100, whatsappCap: 100, windowStart: 0, windowEnd: 24, timezone: "UTC", whatsappMode: "mock", fromEmail: "saad@studio.example" });
function capture() {
  const make = (channel: "email" | "whatsapp"): ChannelAdapter => ({
    id: "mock",
    channel,
    validate: () => ({ ok: true }),
    async send(msg) {
      return { providerId: "prov-" + msg.id };
    },
  });
  setAdapters({ email: make("email"), whatsapp: make("whatsapp") });
}
async function sendTo(l: Lead, channel: "email" | "whatsapp" = "email", at = t0) {
  const m = createDraft({ leadId: l.id, channel, kind: "manual", subject: channel === "email" ? "Your website" : "", body: "Hello from the studio" }, { origin, now: at });
  approve([m.id], { origin, now: at });
  const r = await dispatch(m.id, { origin, now: at, manual: true });
  expect(r.ok).toBe(true);
  return m.id;
}
const count = (t: string, where = "1") => (db().prepare(`SELECT count(*) n FROM ${t} WHERE ${where}`).get() as { n: number }).n;
const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");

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
});

test("no data: every figure is zero and no rate is invented", () => {
  const a = analytics("30", t0);
  expect(a.totals).toMatchObject({ leads: 0, sent: 0, reached: 0, replied: 0, meetings: 0 });
  expect(a.funnel.every((f) => f.count === 0 && (f.ofPrevious === null || f.ofPrevious === null))).toBe(true);
  for (const g of ["sequence", "template", "industry", "channel"] as const) expect(a.groups[g]).toEqual([]);
  expect(a.reconciliation).toMatchObject({ messagesSent: 0, logSent: 0, matches: true });
});

test("range parsing and start dates", () => {
  expect(parseRange("7")).toBe("7");
  expect(parseRange("nonsense")).toBe("30");
  expect(rangeStart("all", t0)).toBe("");
  expect(rangeStart("7", t0)).toBe("2026-06-03T12:00:00.000Z");
});

// seeded fixture: 6 leads, 6 real sends, replies from A (meeting), B (interested), E (whatsapp), an auto reply from C
let ids: Record<string, string> = {};
test("seeded fixture: funnel, rates by channel, industry, sequence and template, meetings and reconciliation", async () => {
  const [A, B, C, D] = [lead("Dental"), lead("Dental"), lead("Dental"), lead("Dental")];
  const [E, F] = [lead("Roofing"), lead("Roofing")];
  ids = { A: A.id, B: B.id, C: C.id, D: D.id, E: E.id, F: F.id };
  for (const l of [A, B, C, D]) await sendTo(l, "email");
  for (const l of [E, F]) await sendTo(l, "whatsapp");
  // sequence / template attribution for A, B, C and E
  db().prepare("UPDATE messages SET sequence_id='default-demo-outreach', template_id='default-email-first' WHERE lead_id IN (?,?,?)").run(A.id, B.id, C.id);
  db().prepare("UPDATE messages SET template_id='default-whatsapp-first' WHERE lead_id=?").run(E.id);
  const later = new Date(t0.getTime() + 3_600_000);
  logReply({ leadId: A.id, channel: "email", text: "Yes, lets talk Thursday", outcome: "meeting" }, later);
  logReply({ leadId: B.id, channel: "email", text: "Sounds interesting", outcome: "interested" }, later);
  logReply({ leadId: E.id, channel: "whatsapp", text: "Thanks, send details" }, later);
  ingestInbound({ leadId: C.id, channel: "email", text: "I am out of the office until Monday", source: "manual", autoReply: true }, later);

  const a = analytics("30", new Date(t0.getTime() + 86_400_000));
  expect(a.totals).toMatchObject({ leads: 6, sent: 6, reached: 6, replied: 3, meetings: 1 });
  // funnel counts
  const f = Object.fromEntries(a.funnel.map((s) => [s.key, s.count]));
  expect(f).toMatchObject({ leads: 6, contacted: 6, replied: 3, interested: 2, meeting: 1, proposal: 0, won: 0 });
  for (const k of ["interested", "meeting", "proposal", "won"] as const) expect(f[k]).toBeLessThanOrEqual(f[k === "interested" ? "contacted" : ({ meeting: "interested", proposal: "meeting", won: "proposal" } as const)[k]]);
  expect(a.funnel.find((s) => s.key === "replied")!.ofPrevious).toBeCloseTo(0.5);
  expect(a.funnel.find((s) => s.key === "meeting")!.ofPrevious).toBeCloseTo(0.5);
  // channel
  const ch = Object.fromEntries(a.groups.channel.map((g) => [g.key, g]));
  expect(ch.email).toMatchObject({ sent: 4, reached: 4, replied: 2, meetings: 1, replyRate: 0.5, meetingRate: 0.25 });
  expect(ch.whatsapp).toMatchObject({ sent: 2, reached: 2, replied: 1, meetings: 0, replyRate: 0.5, meetingRate: 0 });
  // industry
  const ind = Object.fromEntries(a.groups.industry.map((g) => [g.key, g]));
  expect(ind.Dental).toMatchObject({ sent: 4, replied: 2, meetings: 1 });
  expect(ind.Roofing).toMatchObject({ sent: 2, replied: 1, meetings: 0 });
  // sequence: A, B, C in the default sequence (A and B replied, C only an auto reply), D, E, F without
  const seq = Object.fromEntries(a.groups.sequence.map((g) => [g.label, g]));
  expect(seq["Demo outreach"]).toMatchObject({ sent: 3, reached: 3, replied: 2, meetings: 1 });
  expect(seq["Not in a sequence"]).toMatchObject({ sent: 3, reached: 3, replied: 1, meetings: 0 });
  // template
  const tpl = Object.fromEntries(a.groups.template.map((g) => [g.label, g]));
  expect(Object.keys(tpl).length).toBe(3); // first email, first whatsapp, written by hand
  expect(tpl["Written by hand"]).toMatchObject({ sent: 2, replied: 0 });
  // small groups are flagged and rows are ordered by volume
  expect(a.groups.channel[0].key).toBe("email");
  expect(a.groups.channel.every((g) => g.lowSample)).toBe(true);
  // reconciliation with messages and send_log
  expect(a.reconciliation).toMatchObject({ messagesSent: 6, logSent: 6, matches: true });
  expect(count("messages", "kind!='reply' AND status IN ('sent','replied') AND sent_at IS NOT NULL")).toBe(6);
  expect(count("send_log", "action='sent'")).toBe(6);
  expect(a.reconciliation.viaMock).toBe(6); // all six went through an adapter reporting itself as the mock
});

test("the period limits sends; older sends move to All time; a lead with a won stage counts in the funnel", async () => {
  const old = new Date("2026-03-01T12:00:00Z");
  const g = lead("Law", "Contacted");
  await sendTo(g, "email", old);
  const a30 = analytics("30", new Date(t0.getTime() + 86_400_000));
  const aAll = analytics("all", new Date(t0.getTime() + 86_400_000));
  expect(aAll.totals.sent).toBe(a30.totals.sent + 1);
  expect(aAll.groups.industry.find((x) => x.key === "Law")?.sent).toBe(1);
  expect(a30.groups.industry.find((x) => x.key === "Law")).toBeUndefined();
  expect(aAll.reconciliation.matches).toBe(true);
  const w = get(g.id);
  w.stage = "Won";
  save(w);
  const won = analytics("all", t0);
  expect(won.funnel.find((s) => s.key === "won")!.count).toBe(1);
  expect(won.funnel.find((s) => s.key === "meeting")!.count).toBe(2); // A's meeting + the won lead
  expect(won.totals.won).toBe(1);
});

test("a bounce is counted against its message and a lost lead is counted as lost, not as progress", async () => {
  const h = lead("Salon");
  const mid = await sendTo(h, "email");
  db().prepare("INSERT INTO bounces(ts,email,kind,detail,lead_id,message_id) VALUES(?,?,?,?,?,?)").run(t0.toISOString(), "x@y.test", "hard", "", h.id, mid);
  const l = get(h.id);
  l.stage = "Lost";
  save(l);
  const a = analytics("all", new Date(t0.getTime() + 86_400_000));
  expect(a.groups.industry.find((x) => x.key === "Salon")).toMatchObject({ sent: 1, bounced: 1, replied: 0 });
  expect(a.totals.lost).toBe(1);
  expect(a.funnel.find((s) => s.key === "interested")!.count).toBe(3); // A, B and the won lead; the lost lead adds nothing
});

test("analytics CSV neutralises formulas and quotes separators", () => {
  const [id] = add([profile.parse({ name: "Formula Co", industry: "=HYPERLINK(\"http://x\")", city: "Leeds", email: "f@formula.test", phone: "+447830000099", state: "Missing" })]);
  db().prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,sent_at,created_at,provider) VALUES(?,?,?,?,?,?,?,?,?,?)").run("m-formula", id, "email", "manual", "s", "b", "sent", t0.toISOString(), t0.toISOString(), "mock");
  const a = analytics("all", new Date(t0.getTime() + 86_400_000));
  const csv = analyticsCsv(a, "industry");
  expect(csv).toContain("\"'=HYPERLINK(\"\"http://x\"\")\"");
  expect(csv.split("\r\n")[0]).toBe("industry,messages_sent,leads_reached,leads_replied,reply_rate_percent,leads_in_meeting,meeting_rate_percent,bounced");
  expect(analyticsCsv(a, "funnel").split("\r\n")[0]).toBe("step,leads,percent_of_previous,percent_of_leads");
  // a message without a log entry shows up as a reconciliation mismatch rather than being hidden
  expect(a.reconciliation.matches).toBe(false);
  expect(a.reconciliation.messagesSent - a.reconciliation.logSent).toBe(1);
  expect(a.reconciliation.viaMock).toBeGreaterThanOrEqual(1);
});

test("analytics stays fast with thousands of messages", () => {
  const lid = ids.A;
  const ins = db().prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,sent_at,created_at) VALUES(?,?,'email','manual','s','b','sent',?,?)");
  db().exec("BEGIN");
  for (let i = 0; i < 8000; i++) ins.run("bulk-" + i, lid, t0.toISOString(), t0.toISOString());
  db().exec("COMMIT");
  const s = performance.now();
  const a = analytics("all", t0);
  expect(performance.now() - s).toBeLessThan(1500);
  expect(a.totals.sent).toBeGreaterThan(8000);
  db().prepare("DELETE FROM messages WHERE id LIKE 'bulk-%'").run();
});

// ------------------------------------------------------------------ backup and restore

test("backup writes a verified snapshot into the private backups folder and never accepts other paths", () => {
  const info = createBackup(t0);
  expect(validName(info.name)).toBe(true);
  expect(info.name).toMatch(/^studio-manual-20260610T120000Z-[0-9a-f]{6}\.sqlite$/);
  const file = backupPath(info.name);
  expect(file.startsWith(backupDir())).toBe(true);
  if (process.platform !== "win32") {
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(backupDir()).mode & 0o777).toBe(0o700);
  }
  const v = verifyBackup(info.name);
  expect(v.ok).toBe(true);
  if (v.ok) {
    expect(v.counts.leads).toBe(all().length);
    expect(v.schemaVersion).toBe(latest);
  }
  expect(listBackups().map((b) => b.name)).toContain(info.name);
  expect(count("send_log", "action='backup'")).toBeGreaterThanOrEqual(1);
  // the log records the file name, never contents
  expect((db().prepare("SELECT detail FROM send_log WHERE action='backup' ORDER BY id DESC").get() as { detail: string }).detail).toContain(info.name);
  for (const bad of ["../studio.sqlite", "studio.sqlite", "studio-manual-x.sqlite", info.name + "/../x", "C:\\x.sqlite", ""]) expect(() => backupPath(bad)).toThrow();
});

test("verify is read-only and refuses damaged, foreign and newer databases", () => {
  const info = createBackup(new Date(t0.getTime() + 1000));
  const file = backupPath(info.name);
  const before = sha(file);
  expect(verifyFile(file).ok).toBe(true);
  expect(sha(file)).toBe(before);

  const bad = join(dir, "broken.sqlite");
  writeFileSync(bad, readFileSync(file).subarray(0, 4096)); // truncated
  expect(verifyFile(bad).ok).toBe(false);
  writeFileSync(bad, "this is not a database");
  expect(verifyFile(bad)).toMatchObject({ ok: false });
  expect(verifyFile(join(dir, "missing.sqlite"))).toMatchObject({ ok: false });

  const foreign = join(dir, "foreign.sqlite");
  const f = new DatabaseSync(foreign);
  f.exec("CREATE TABLE x(a); INSERT INTO x VALUES(1)");
  f.close();
  const fv = verifyFile(foreign);
  expect(fv.ok).toBe(false);

  const newer = join(dir, "newer.sqlite");
  copyFileSync(file, newer);
  const nd = new DatabaseSync(newer);
  nd.prepare("UPDATE studio_settings SET value='9999' WHERE name='schema_version'").run();
  nd.close();
  const nv = verifyFile(newer);
  expect(nv.ok).toBe(false);
  if (!nv.ok) expect(nv.error).toContain("newer");
});

test("backup → change → restore round trip returns the original data and keeps a pre-restore backup", () => {
  const leadsBefore = all().length;
  const supBefore = listSuppression().length;
  const messagesBefore = count("messages");
  addSuppression("email", "before@example.test", "kept");
  const snap = createBackup(new Date(t0.getTime() + 2000));
  const keptLeads = all().length;
  const keptMessages = count("messages");
  expect(keptLeads).toBe(leadsBefore);

  // damage the live data after the backup
  const extra = lead("Cafe");
  db().prepare("DELETE FROM messages WHERE rowid IN (SELECT rowid FROM messages LIMIT 2)").run();
  addSuppression("email", "after@example.test", "should disappear");
  expect(all().length).toBe(keptLeads + 1);
  expect(extra.id).toBeTruthy();

  const r = restoreFrom(backupPath(snap.name), { now: new Date(t0.getTime() + 3000) });
  expect(r.schemaVersion).toBe(latest);
  expect(r.preRestore.kind).toBe("pre-restore");
  expect(r.preRestore.name).toMatch(/^studio-pre-restore-/);

  // the shared connection was closed by the swap and reopens on the restored file
  expect(all().length).toBe(keptLeads);
  expect(count("messages")).toBe(keptMessages);
  expect(listSuppression().some((s) => s.key === "before@example.test")).toBe(true);
  expect(listSuppression().some((s) => s.key === "after@example.test")).toBe(false);
  expect(count("leads_index")).toBe(keptLeads); // the search index came back with it
  expect(schemaVersion(db())).toBe(latest);
  expect(supBefore).toBeLessThanOrEqual(listSuppression().length);
  expect(messagesBefore).toBeLessThanOrEqual(keptMessages);

  // the pre-restore backup holds the state that was replaced, so the restore can be undone
  const pre = verifyFile(backupPath(r.preRestore.name));
  expect(pre.ok && pre.counts.leads).toBe(keptLeads + 1);
  const undo = restoreFrom(backupPath(r.preRestore.name), { now: new Date(t0.getTime() + 4000) });
  expect(all().length).toBe(keptLeads + 1);
  expect(listSuppression().some((s) => s.key === "after@example.test")).toBe(true);
  expect(undo.preRestore.name).not.toBe(r.preRestore.name);
});

test("restore validates before replacing anything: bad files leave the live database untouched", () => {
  const live = join(dir, "studio.sqlite");
  closeDb();
  const before = sha(live);
  const leadsBefore = all().length;
  const preBefore = listBackups().filter((b) => b.kind === "pre-restore").length;
  closeDb();
  for (const name of ["broken.sqlite", "foreign.sqlite", "newer.sqlite", "missing.sqlite"])
    expect(() => restoreFrom(join(dir, name))).toThrow();
  expect(() => restoreFrom(live)).toThrow(); // the live file itself
  expect(listBackups().filter((b) => b.kind === "pre-restore").length).toBe(preBefore); // no pre-restore backup for a refused restore
  expect(all().length).toBe(leadsBefore);
  closeDb();
  expect(sha(live)).toBe(before);
  expect(existsSync(join(dir, "studio.sqlite-wal"))).toBe(false);
});

test("restore refuses while a worker lease is active and upgrades an older backup on a copy", () => {
  const snap = createBackup(new Date(t0.getTime() + 5000));
  db().prepare("INSERT OR REPLACE INTO worker_lock(name,holder,expires_at) VALUES('tick','w1',?)").run(new Date(Date.now() + 120_000).toISOString());
  expect(() => restoreFrom(backupPath(snap.name))).toThrow(/worker/i);
  db().prepare("DELETE FROM worker_lock").run();

  // an older backup: schema version rewound to 7 inside a copy
  const old = join(dir, "older.sqlite");
  copyFileSync(backupPath(snap.name), old);
  const od = new DatabaseSync(old);
  od.exec("DROP TABLE IF EXISTS schema_migrations"); // an older backup has only the single marker
  od.prepare("UPDATE studio_settings SET value='7' WHERE name='schema_version'").run();
  od.close();
  const ov = verifyFile(old);
  expect(ov.ok && ov.needsUpgrade).toBe(true);
  const sourceHash = sha(old);
  const r = restoreFrom(old);
  expect(sha(old)).toBe(sourceHash); // the source file is never modified
  expect(r.schemaVersion).toBe(latest);
  expect(schemaVersion(db())).toBe(latest);
  expect(readdirSync(dir).some((f) => f.includes(".tmp."))).toBe(false);
});

// ------------------------------------------------------------------ suppression import / export

test("suppression export → import round trip, formulas guarded, import only adds", () => {
  db().prepare("DELETE FROM suppression").run();
  addSuppression("email", "a@one.test", 'said "stop", twice');
  addSuppression("domain", "blocked.test", "line\nbreak");
  addSuppression("phone", "+44 7700 900123", "");
  const csv = suppressionCsv();
  expect(csv.split("\r\n")[0]).toBe("key,kind,reason,created_at");
  const parsed = parseCsv(csv);
  expect(parsed.length).toBe(4);
  expect(parsed.find((r) => r[0] === "a@one.test")![2]).toBe('said "stop", twice');
  expect(parsed.find((r) => r[0] === "blocked.test")![2]).toBe("line\nbreak");

  const before = listSuppression().length;
  const dry = importSuppression(csv + "new@two.test,email,fresh\r\n", { dryRun: true });
  expect(dry).toMatchObject({ dryRun: true, added: 1, unchanged: 3 });
  expect(listSuppression().length).toBe(before); // preview changed nothing

  const real = importSuppression(csv + "new@two.test,email,fresh\r\nnot an address,email,\r\n,,\r\n+1 202 555 0188\r\nexample.org\r\n");
  expect(real.added).toBe(3);
  expect(real.skipped).toEqual([{ line: 6, reason: "Enter a valid email address" }]);
  const keys = listSuppression().map((s) => s.key);
  expect(keys).toEqual(expect.arrayContaining(["new@two.test", "12025550188", "example.org"]));
  // nothing was removed
  expect(keys).toEqual(expect.arrayContaining(["a@one.test", "blocked.test"]));
  expect(count("send_log", "action='suppression_import'")).toBe(1);

  // header with other column order, and a re-import is idempotent
  const again = importSuppression("reason,email\r\nasked,new@two.test\r\n");
  expect(again).toMatchObject({ added: 0, updated: 1 });
  expect(listSuppression().find((s) => s.key === "new@two.test")!.reason).toBe("asked");
  // the apostrophe an export puts before a formula-looking cell is removed on import
  expect(importSuppression("key\r\n'+12025550199\r\n").added).toBe(1);
  expect(listSuppression().some((s) => s.key === "12025550199")).toBe(true);
});

test("suppression import rejects oversized files", () => {
  const rows = Array.from({ length: 20_002 }, (_, i) => `u${i}@bulk.test`).join("\n");
  expect(() => importSuppression(rows, { dryRun: true })).toThrow(/At most/);
});
