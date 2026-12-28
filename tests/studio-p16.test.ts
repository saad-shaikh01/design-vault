import { test, expect, beforeAll, afterAll, describe } from "vitest";
import { randomUUID } from "node:crypto";
const { DatabaseSync } = (await import("node:module")).createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite"); // vite cannot resolve node:sqlite itself
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { latest, migrate, migrations, schemaVersion } from "../lib/studio/migrate";
import { profile } from "../lib/studio/model";
import { add, closeDb, count, db, get, save } from "../lib/studio/store";
import { listLeads, parseQuery } from "../lib/studio/api/leads-list";
import { addTask, timeline } from "../lib/studio/api/workspace";
import { addContact, contactsFor, deleteContact, localTime, telHref, updateContact } from "../lib/studio/crm/contacts";
import { addField, checkValue, deleteField, listFields, setValues, valuesFor } from "../lib/studio/crm/fields";
import { forgetTag, listTags, setTagColour } from "../lib/studio/crm/tags";
import { addCrmTask, calendar, listCrmTasks, rescheduleTask } from "../lib/studio/crm/tasks";
import { interactionsFor, logInteraction } from "../lib/studio/crm/interactions";
import { eventType, unifiedTimeline } from "../lib/studio/crm/timeline";
import { callScript, markSocialSent, profileUrl, socialAssist } from "../lib/studio/crm/social";
import { roi, roiCsv } from "../lib/studio/crm/roi";
import { findDuplicates, listMerges, mergeContacts, mergeLeads, previewContactMerge, previewMerge, undoMerge } from "../lib/studio/crm/merge";
import { crmGet, leadCrmOp } from "../lib/studio/crm/api";
import { suppressLead, unsubscribe } from "../lib/studio/messaging/optout";
import { unsubscribeToken } from "../lib/studio/messaging/unsubscribe";
import { suppressedBy } from "../lib/studio/messaging/suppression";
import { bulk } from "../lib/studio/api/bulk";

const dir = "exports/studio-p16-test-" + randomUUID();
const q = (s = "") => parseQuery(new URLSearchParams(s));
const mk = (name: string, extra: Record<string, unknown> = {}) =>
  add(
    [
      profile.parse({
        name,
        industry: "Roofing",
        city: "Leeds " + name,
        state: "Missing",
        phone: "+4477000" + Math.floor(Math.random() * 90000 + 10000),
        ...extra,
      }),
    ],
    false,
  )[0];
type Msg = Record<string, string | number | null>;
const msg = (leadId: string, o: Msg = {}) => {
  const id = randomUUID();
  const m: Msg = {
    channel: "email",
    kind: "first",
    subject: "Hello",
    body: "Body",
    status: "sent",
    created_at: "2026-06-01T10:00:00.000Z",
    sent_at: "2026-06-01T10:00:00.000Z",
    received_at: null,
    sequence_id: null,
    step: null,
    template_id: null,
    outcome: null,
    classification: null,
    ...o,
  };
  db()
    .prepare(
      "INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,sent_at,received_at,created_at,sequence_id,step,template_id,outcome,classification) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .run(id, leadId, m.channel, m.kind, m.subject, m.body, m.status, m.sent_at, m.received_at, m.created_at, m.sequence_id, m.step, m.template_id, m.outcome, m.classification);
  return id;
};

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  delete process.env.STUDIO_SENDER;
  db();
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

describe("migration", () => {
  test("version 90 is the P16 migration, sorted, and adds the CRM tables", () => {
    const versions = migrations.map((m) => m.version);
    expect([...versions].sort((a, b) => a - b)).toEqual(versions);
    expect(versions).toContain(90);
    expect(schemaVersion(db())).toBe(latest);
    for (const t of ["contacts", "tag_defs", "field_defs", "field_values", "interactions", "merge_log", "lead_aliases"])
      expect(db().prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(t)).toBeTruthy();
  });

  test("an existing version 8 database upgrades, keeps its tasks and takes a backup", () => {
    const old = join(dir, "old");
    mkdirSync(old, { recursive: true });
    const file = join(old, "studio.sqlite");
    const d = new DatabaseSync(file);
    d.exec(`CREATE TABLE studio_settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE leads(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,token TEXT UNIQUE,body TEXT NOT NULL);`);
    for (const m of migrations.filter((x) => x.version <= 8)) {
      m.up(d);
      d.prepare(
        "INSERT INTO studio_settings(name,value) VALUES('schema_version',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
      ).run(String(m.version));
    }
    d.prepare("INSERT INTO tasks(id,lead_id,due_at,title,done) VALUES('t1','l1','2026-06-01','Call',0)").run();
    expect(migrate(d, file, true)).toBe(latest);
    expect(d.prepare("SELECT kind,due_time FROM tasks WHERE id='t1'").get()).toMatchObject({ kind: "task", due_time: "" });
    expect(existsSync(file + ".bak-8")).toBe(true);
    d.close();
  });
});

describe("contacts", () => {
  test("first contact is primary, one primary at a time, delete promotes another", () => {
    const id = mk("Contact Co");
    const a = addContact(id, { name: "Ann", role: "Owner", timezone: "Europe/London", bestChannel: "whatsapp", phone: "+44 7700 900123" });
    const b = addContact(id, { name: "Bob", role: "Manager" });
    expect(contactsFor(id).map((c) => [c.name, c.is_primary])).toEqual([["Ann", 1], ["Bob", 0]]);
    updateContact(id, b, { name: "Bob", primary: true });
    expect(contactsFor(id).filter((c) => c.is_primary).map((c) => c.name)).toEqual(["Bob"]);
    deleteContact(id, b);
    expect(contactsFor(id).map((c) => [c.id === a, c.is_primary])).toEqual([[true, 1]]);
  });
  test("validates time zone, channel, email and length; other leads' contacts are out of reach", () => {
    const id = mk("Valid Co");
    const other = mk("Other Co");
    expect(() => addContact(id, { name: "X", timezone: "Mars/Olympus" })).toThrow();
    expect(() => addContact(id, { name: "X", bestChannel: "fax" })).toThrow();
    expect(() => addContact(id, { name: "X", email: "nope" })).toThrow();
    expect(() => addContact(id, { name: "" })).toThrow();
    const c = addContact(other, { name: "Zed" });
    expect(() => updateContact(id, c, { name: "Hijack" })).toThrow(/not found/);
    expect(() => deleteContact(id, c)).toThrow(/not found/);
    expect(contactsFor(other)).toHaveLength(1);
    expect(() => addContact(randomUUID(), { name: "Ghost" })).toThrow();
  });
  test("a business holds at most 25 contacts", () => {
    const id = mk("Crowd Co");
    for (let i = 0; i < 25; i++) addContact(id, { name: "P" + i });
    expect(() => addContact(id, { name: "Extra" })).toThrow(/at most 25/);
  });
  test("control and bidi characters are stripped from stored text", () => {
    const id = mk("Clean Co");
    addContact(id, { name: "Ann", role: "Own\u202eer\u0007" });
    expect(contactsFor(id)[0].role).toBe("Owner");
  });
  test("tel links keep only digits and a leading plus; local time follows the zone", () => {
    expect(telHref("+44 (0)7700-900 123")).toBe("tel:+4407700900123");
    expect(telHref("javascript:alert(1)")).toBeNull();
    expect(telHref("123")).toBeNull();
    expect(telHref("0161 496 0000")).toBe("tel:01614960000");
    expect(localTime("Asia/Karachi", new Date("2026-06-10T10:00:00Z"))).toBe("15:00");
    expect(localTime("", new Date())).toBe("");
  });
});

describe("tags and custom fields", () => {
  test("tag colours come from a fixed palette and show on tags in use", () => {
    const id = mk("Tagged Co");
    expect(bulk({ action: "tag", ids: [id], tag: "vip" }).changed).toBe(1);
    expect(listTags().find((t) => t.name === "vip")).toMatchObject({ colour: "slate", count: 1 });
    setTagColour("VIP", "violet");
    expect(listTags().find((t) => t.name.toLowerCase() === "vip")).toMatchObject({ colour: "violet", count: 1 });
    expect(() => setTagColour("vip", "url(javascript:1)")).toThrow();
    setTagColour("unused", "teal");
    expect(listTags().find((t) => t.name === "unused")?.count).toBe(0);
    forgetTag("unused");
    expect(listTags().some((t) => t.name === "unused")).toBe(false);
  });
  test("field definitions validate; values are typed and clearable; the list filter finds them", () => {
    const sel = addField({ name: "Budget band", kind: "select", options: ["Low", "Mid", "High"] });
    const num = addField({ name: "Staff", kind: "number" });
    const dt = addField({ name: "Renewal", kind: "date" });
    expect(() => addField({ name: "budget band", kind: "text" })).toThrow(/already exists/);
    expect(() => addField({ name: "Empty", kind: "select", options: [] })).toThrow();
    expect(() => addField({ name: "Comma", kind: "select", options: ["a,b"] })).toThrow();
    const id = mk("Fielded Co");
    setValues(id, { [sel]: "Mid", [num]: " 12 ", [dt]: "2026-09-01" });
    expect(valuesFor(id)).toEqual({ [sel]: "Mid", [num]: "12", [dt]: "2026-09-01" });
    expect(() => setValues(id, { [sel]: "Huge" })).toThrow();
    expect(() => setValues(id, { [num]: "abc" })).toThrow();
    expect(() => setValues(id, { [dt]: "tomorrow" })).toThrow();
    expect(() => setValues(id, { nope: "x" })).toThrow(/Unknown/);
    setValues(id, { [num]: "" });
    expect(valuesFor(id)[num]).toBeUndefined();
    expect(checkValue(listFields().find((f) => f.id === sel)!, "")).toBe("");
    expect(listLeads(q(`field=${sel}:Mid`)).items.map((r) => r.id)).toEqual([id]);
    expect(listLeads(q(`field=${sel}:mid`)).total).toBe(1);
    expect(listLeads(q(`field=${sel}:Low`)).total).toBe(0);
    expect(listLeads(q(`field=${sel}:Mid,${num}:12`)).total).toBe(0);
    deleteField(num);
    expect(db().prepare("SELECT count(*) n FROM field_values WHERE field_id=?").get(num)).toMatchObject({ n: 0 });
  });
  test("values stay out of the lead body but changes reach the timeline", () => {
    const f = addField({ name: "Notes field", kind: "text" });
    const id = mk("Body Co");
    setValues(id, { [f]: "private thing" });
    expect(JSON.stringify(get(id))).not.toContain("private thing");
    expect(unifiedTimeline(get(id)).some((t) => t.type === "field")).toBe(true);
  });
});

describe("tasks, reminders and calendar", () => {
  test("reminders carry a time, validate, and appear in the month grid", () => {
    const id = mk("Task Co");
    const c = addContact(id, { name: "Pat" });
    addCrmTask(id, { title: "Call Pat", due: "2026-06-10", time: "09:30", kind: "reminder", contactId: c });
    addCrmTask(id, { title: "Send quote", due: "2026-06-24" });
    addTask(id, { title: "Legacy task", due: "2026-06-24" });
    expect(() => addCrmTask(id, { title: "x", due: "", time: "09:00" })).toThrow();
    expect(() => addCrmTask(id, { title: "x", due: "2026-06-01", time: "25:00" })).toThrow();
    expect(() => addCrmTask(id, { title: "x", contactId: randomUUID() })).toThrow(/Contact not found/);
    const cal = calendar("2026-06");
    expect(cal.days.length % 7).toBe(0);
    expect(cal.days[0].date).toBe("2026-06-01"); // 1 June 2026 is a Monday
    expect(cal.days.find((d) => d.date === "2026-06-10")!.tasks[0]).toMatchObject({ title: "Call Pat", kind: "reminder", due_time: "09:30", lead_name: "Task Co" });
    expect(cal.days.find((d) => d.date === "2026-06-24")!.tasks).toHaveLength(2);
    expect(() => calendar("2026-13")).toThrow();
    const t = cal.days.find((d) => d.date === "2026-06-24")!.tasks[0];
    rescheduleTask(t.id, "2026-06-25", "14:00");
    expect(calendar("2026-06").days.find((d) => d.date === "2026-06-25")!.tasks[0].due_time).toBe("14:00");
    expect(listCrmTasks({ done: false, from: "2026-06-01", to: "2026-06-30" }).length).toBeGreaterThanOrEqual(3);
  });
});

describe("call and meeting log", () => {
  test("an interested call moves the lead forward once and never backwards", () => {
    const id = mk("Call Co");
    logInteraction(id, "call", { outcome: "no_answer" });
    expect(get(id).stage).toBe("New");
    logInteraction(id, "call", { outcome: "interested", note: "Wants a demo", durationMin: 6 });
    expect(get(id).stage).toBe("Interested");
    const l = get(id);
    l.stage = "Proposal";
    save(l);
    logInteraction(id, "call", { outcome: "interested" });
    expect(get(id).stage).toBe("Proposal");
    expect(interactionsFor(id)).toHaveLength(3);
  });
  test("a held meeting reaches Meeting, a lost lead stays lost, a follow-up creates a reminder", () => {
    const id = mk("Meet Co");
    logInteraction(id, "meeting", { outcome: "held", title: "Intro", followUp: "2026-07-01" });
    expect(get(id).stage).toBe("Meeting");
    expect(get(id).follow).toBe("2026-07-01");
    expect(listCrmTasks({ from: "2026-07-01", to: "2026-07-01" }).some((t) => t.lead_id === id && t.kind === "reminder")).toBe(true);
    const lost = mk("Lost Co");
    const l = get(lost);
    l.stage = "Lost";
    save(l);
    logInteraction(lost, "meeting", { outcome: "held" });
    expect(get(lost).stage).toBe("Lost");
  });
  test("a do-not-contact lead gets no stage change or reminder; bad input is rejected", () => {
    const id = mk("Blocked Call Co");
    const l = get(id);
    suppressLead(l, "test");
    save(l);
    logInteraction(id, "call", { outcome: "interested", followUp: "2026-07-02" });
    expect(get(id).stage).toBe("New");
    expect(listCrmTasks({ from: "2026-07-02", to: "2026-07-02" }).some((t) => t.lead_id === id)).toBe(false);
    expect(() => logInteraction(id, "call", { outcome: "exploded" })).toThrow();
    expect(() => logInteraction(id, "call", { outcome: "spoke", contactId: randomUUID() })).toThrow(/Contact not found/);
  });
});

describe("unified timeline", () => {
  test("orders by instant across sources and offsets, with a stable tie-break", () => {
    const id = mk("Order Co");
    const l = get(id);
    l.events = [
      { date: "2026-06-05T10:00:00.000Z", text: "Stage New → Contacted" },
      { date: "2026-06-01T09:00:00.000Z", text: "Plain note" },
    ];
    save(l);
    msg(id, { sent_at: "2026-06-02T12:00:00.000Z", created_at: "2026-06-02T11:59:00.000Z", subject: "First" });
    // 14:30 at +05:00 is 09:30Z on the 3rd: later than the note of the 1st, earlier than the stage change on the 5th
    msg(id, { kind: "reply", status: "replied", sent_at: null, received_at: "2026-06-03T14:30:00+05:00", created_at: "2026-06-03T10:00:00.000Z", subject: "Re: Hello", body: "Sounds good" });
    db().prepare("INSERT INTO activity(lead_id,ts,type,detail) VALUES(?,?,?,?)").run(id, "2026-06-04T08:00:00.000Z", "call", "Call · spoke");
    const t = unifiedTimeline(get(id));
    expect(t.map((x) => x.type)).toEqual(["status", "call", "message_in", "message_out", "note"]);
    expect(t.find((x) => x.type === "message_in")).toMatchObject({ direction: "in", channel: "email" });
    expect(t.find((x) => x.type === "message_out")!.direction).toBe("out");
    msg(id, { sent_at: "2026-06-06T00:00:00.000Z", created_at: "2026-06-06T00:00:00.000Z", subject: "Tie A" });
    msg(id, { sent_at: "2026-06-06T00:00:00.000Z", created_at: "2026-06-06T00:00:00.000Z", subject: "Tie B" });
    const a = unifiedTimeline(get(id)).map((x) => x.text);
    expect(unifiedTimeline(get(id)).map((x) => x.text)).toEqual(a);
    expect(a.slice(0, 2).every((x) => x.includes("Tie"))).toBe(true);
    expect(unifiedTimeline(get(id), 2)).toHaveLength(2);
    const cut = "2026-06-03T00:00:00Z";
    expect(unifiedTimeline(get(id), 50, cut).every((x) => Date.parse(x.ts) < Date.parse(cut))).toBe(true);
    expect(timeline(get(id)).map((x) => x.text)).toEqual(a);
  });
  test("drafts stay out, sends are not repeated by their legacy note, text is one safe line", () => {
    const id = mk("Dedupe Co");
    msg(id, { status: "draft", sent_at: null, subject: "Draft only" });
    msg(id, { subject: "Real\u202e send\nsecond line" });
    const l = get(id);
    l.events.unshift({ date: "2026-06-01T10:00:00.000Z", text: "Email sent · Real send" });
    save(l);
    const t = unifiedTimeline(get(id));
    expect(t.some((x) => x.text.includes("Draft only"))).toBe(false);
    expect(t.filter((x) => /Email sent/.test(x.text))).toHaveLength(1);
    expect(t.find((x) => x.type === "message_out")!.text).toBe("Email sent · Real send second line");
  });
  test("classifies stage changes, payments and pitch notes", () => {
    expect(eventType("Stage New → Contacted")).toBe("status");
    expect(eventType("Interested · Follow up 2026-07-01")).toBe("status");
    expect(eventType("Payment recorded · handover updated")).toBe("payment");
    expect(eventType("Link revoked")).toBe("pitch");
    expect(eventType("Called, no answer")).toBe("note");
  });
  test("pitch page loads reach the timeline once per half hour; payments appear", () => {
    const id = mk("Pitch Co");
    const l = get(id);
    l.share = { token: "tok-" + id, expires: Date.now() + 1e9, tracking: true } as never;
    l.events.unshift({ date: new Date().toISOString(), text: "Payment recorded · handover updated" });
    save(l);
    count("tok-" + id, true);
    count("tok-" + id, true);
    count("tok-" + id, false);
    const t = unifiedTimeline(get(id));
    expect(t.filter((x) => x.type === "pitch")).toHaveLength(1);
    expect(t.some((x) => x.type === "payment")).toBe(true);
  });
});

describe("assisted social", () => {
  const pitched = () => {
    const id = mk("Social Co", { social: "https://www.instagram.com/socialco" });
    const l = get(id);
    l.demo = { headline: "H", intro: "I", cta: "Book", reference: "x", accent: "#000", style: "Auto", art: "" };
    l.share = {
      token: "s-" + id,
      expires: Date.now() + 1e9,
      tracking: false,
      profile: l.profile,
      demo: l.demo,
      offer: { scope: "s", price: 1000, timeline: "2w", booking: "", payment: "", invoice: "", delivery: "" },
    } as never;
    save(l);
    return id;
  };
  test("profile links are offered only on the platform's own https domain", () => {
    const l = (social: string) => ({ profile: { social } }) as never;
    expect(profileUrl(l("https://www.instagram.com/x"), "instagram")).toBe("https://www.instagram.com/x");
    expect(profileUrl(l("https://instagram.com.evil.example/x"), "instagram")).toBeNull();
    expect(profileUrl(l("http://instagram.com/x"), "instagram")).toBeNull();
    expect(profileUrl(l("https://www.instagram.com/x"), "linkedin")).toBeNull();
    expect(profileUrl(l("https://user:pw@www.linkedin.com/in/x"), "linkedin")).toBeNull();
    expect(profileUrl(l(""), "instagram")).toBeNull();
  });
  test("the text and call script need a current pitch and respect do-not-contact", () => {
    const id = mk("No Pitch Co");
    expect(socialAssist(get(id), "instagram", "http://localhost", "Sam")).toMatchObject({ available: false });
    expect(callScript(get(id), "http://localhost", "Sam")).toMatchObject({ available: false });
    const p = pitched();
    const a = socialAssist(get(p), "instagram", "http://localhost:3000", "Sam");
    expect(a.available && a.text).toContain("/p/s-" + p);
    expect(a.url).toBe("https://www.instagram.com/socialco");
    const s = callScript(get(p), "http://localhost:3000", "Sam");
    expect(s.available && s.text).toContain("this is Sam");
    const l = get(p);
    suppressLead(l, "dnc");
    save(l);
    expect(socialAssist(get(p), "instagram", "http://localhost", "Sam").available).toBe(false);
    expect(() => markSocialSent(p, { channel: "instagram", text: "hi" })).toThrow(/do not contact/);
  });
  test("mark as sent records a message, the send log, counters, stage and follow-up", () => {
    const id = pitched();
    const mid = markSocialSent(id, { channel: "linkedin", text: "Hi there" }, new Date("2026-06-10T10:00:00Z"));
    expect(db().prepare("SELECT status,provider,channel FROM messages WHERE id=?").get(mid)).toMatchObject({ status: "sent", provider: "assisted", channel: "linkedin" });
    expect(db().prepare("SELECT action FROM send_log WHERE message_id=?").get(mid)).toMatchObject({ action: "sent" });
    const l = get(id);
    expect(l).toMatchObject({ sent: 1, stage: "Contacted", follow: "2026-06-13" });
    expect(unifiedTimeline(l).filter((t) => /LinkedIn sent/.test(t.text))).toHaveLength(1);
    expect(() => markSocialSent(id, { channel: "tiktok", text: "x" })).toThrow();
    expect(() => markSocialSent(id, { channel: "instagram", text: "" })).toThrow();
  });
});

describe("source ROI", () => {
  test("counts leads, reached, replies, meetings, wins and revenue per group; rates are null without sends", () => {
    const mkLead = (name: string, source: string, stage: string, price = 0, paid = false) => {
      const id = mk(name, { source, industry: "Plumbing" });
      const l = get(id);
      l.stage = stage as never;
      if (price) l.share = { token: "r-" + id, expires: 1, offer: { price } } as never;
      l.paid = paid;
      save(l);
      return id;
    };
    const a1 = mkLead("Roi A1", "ROI Maps", "Won", 2000, true);
    const a2 = mkLead("Roi A2", "ROI Maps", "Contacted");
    const a3 = mkLead("Roi A3", "ROI Maps", "Lost");
    const b1 = mkLead("Roi B1", "ROI Referral", "Delivered", 1500);
    mkLead("Roi C1", "ROI Never", "New");
    for (const id of [a1, a2, a3, b1]) msg(id, { template_id: "default-email-first", sequence_id: "default-demo-outreach", step: 0 });
    msg(a1, { kind: "reply", status: "replied", sent_at: null, received_at: "2026-06-02T10:00:00Z" });
    msg(a2, { kind: "reply", status: "replied", sent_at: null, received_at: "2026-06-02T10:00:00Z", classification: "out_of_office" });
    logInteraction(a2, "meeting", { outcome: "held" });
    const r = roi("all");
    const maps = r.groups.source.find((g) => g.key === "ROI Maps")!;
    expect(maps).toMatchObject({ leads: 3, reached: 3, replies: 1, wins: 1, revenue: 2000, collected: 2000 });
    expect(maps.meetings).toBe(2);
    expect(r.groups.source.find((g) => g.key === "ROI Referral")).toMatchObject({ wins: 1, revenue: 1500, collected: 0 });
    expect(r.groups.source.find((g) => g.key === "ROI Never")).toMatchObject({ leads: 1, reached: 0, replyRate: null, replies: 0 });
    expect(maps.replyRate).toBeCloseTo(1 / 3);
    expect(r.groups.template.find((g) => g.key === "default-email-first")!.reached).toBeGreaterThanOrEqual(4);
    expect(r.groups.sequence.some((g) => g.key === "default-demo-outreach")).toBe(true);
    expect(r.groups.industry.find((g) => g.key === "Plumbing")!.leads).toBeGreaterThanOrEqual(5);
    expect(r.totals.revenue).toBeGreaterThanOrEqual(3500);
    mkLead("Formula lead", "=evil", "New");
    expect(roiCsv(roi("all"), "source")).toContain("'=evil");
    expect(roi("7").range).toBe("7");
  });
});

describe("duplicate finder and merging", () => {
  const setup = (a: Record<string, unknown> = {}, b: Record<string, unknown> = {}) => {
    const stamp = randomUUID().slice(0, 8);
    const pa = mk("Dup Alpha " + stamp, { email: `a${stamp}@alpha.example`, ...a });
    const pb = mk("Dup Beta " + stamp, { email: `b${stamp}@beta.example`, ...b });
    return [pa, pb] as const;
  };

  test("finds shared email, phone and name plus city", () => {
    const stamp = randomUUID().slice(0, 6);
    const x = mk("Twin " + stamp, { email: `t${stamp}@x.example`, city: "Hull" });
    const y = add([profile.parse({ name: "Other " + stamp, email: `T${stamp}@X.example`, city: "Bath" })], false)[0];
    const z = add([profile.parse({ name: "Same Name " + stamp, city: "Derby" })], false)[0];
    const w = add([profile.parse({ name: "same-name " + stamp, city: "derby" })], false)[0];
    const groups = findDuplicates(500);
    const has = (a: string, b: string) => groups.some((g) => g.leads.some((l) => l.id === a) && g.leads.some((l) => l.id === b));
    expect(has(x, y)).toBe(true);
    expect(has(z, w)).toBe(true);
    expect(groups.find((g) => g.leads.some((l) => l.id === x))!.reason).toContain("same email");
    expect(has(x, z)).toBe(false);
  });

  test("preview writes nothing and needs confirmation to apply", () => {
    const [a, b] = setup({}, { phone: "+44 7000 111222", services: "Roofing repairs" });
    const beforeA = JSON.stringify(get(a));
    const beforeRows = db().prepare("SELECT count(*) n FROM merge_log").get();
    const p = previewMerge(a, b);
    expect(p.filled).toContain("services");
    expect(JSON.stringify(get(a))).toBe(beforeA);
    expect(db().prepare("SELECT count(*) n FROM merge_log").get()).toEqual(beforeRows);
    expect(() => mergeLeads(a, b, {})).toThrow(/confirm/);
    expect(() => mergeLeads(a, a, { confirm: true })).toThrow(/different/);
    expect(() => previewMerge(a, "not-a-uuid")).toThrow();
    expect(get(b)).toBeTruthy();
  });

  test("moves notes, messages, tasks, contacts, fields and send history; nothing is lost", () => {
    const [a, b] = setup({}, { phone: "+44 7000 333444", services: "Gutters" });
    const field = addField({ name: "F" + randomUUID().slice(0, 6), kind: "text" });
    const lb = get(b);
    lb.events = [{ date: "2026-05-01T08:00:00.000Z", text: "Secret note about B" }];
    lb.tags = ["from-b"];
    lb.sent = 2;
    save(lb);
    const m1 = msg(b, { subject: "B message" });
    const r1 = msg(b, { kind: "reply", status: "replied", sent_at: null, received_at: "2026-06-02T09:00:00Z", subject: "Re: B", body: "reply from B" });
    db().prepare("INSERT INTO send_log(ts,lead_id,message_id,channel,action,detail) VALUES('2026-06-01T10:00:00Z',?,?,'email','sent','mock')").run(b, m1);
    addTask(b, { title: "B task" });
    addContact(b, { name: "Bea" });
    setValues(b, { [field]: "b-value" });
    const logBefore = (db().prepare("SELECT count(*) n FROM send_log").get() as { n: number }).n;
    const mergeId = mergeLeads(a, b, { confirm: true });
    expect(() => get(b)).toThrow();
    const kept = get(a);
    expect(kept.tags).toContain("from-b");
    expect(kept.sent).toBe(2);
    expect(kept.profile.services).toBe("Gutters");
    expect(kept.events.some((e) => e.text.includes("Secret note about B"))).toBe(true);
    for (const id of [m1, r1]) expect(db().prepare("SELECT lead_id FROM messages WHERE id=?").get(id)).toEqual({ lead_id: a });
    expect(db().prepare("SELECT count(*) n FROM tasks WHERE lead_id=? AND title='B task'").get(a)).toMatchObject({ n: 1 });
    expect(contactsFor(a).map((c) => c.name)).toContain("Bea");
    expect(contactsFor(a).filter((c) => c.is_primary).length).toBeLessThanOrEqual(1);
    expect(valuesFor(a)[field]).toBe("b-value");
    expect(contactsFor(a).some((c) => c.email.endsWith("@beta.example") || c.phone.includes("7000 333444"))).toBe(true);
    expect((db().prepare("SELECT count(*) n FROM send_log").get() as { n: number }).n).toBeGreaterThan(logBefore);
    expect(db().prepare("SELECT message_id FROM send_log WHERE message_id=?").all(m1)).toHaveLength(1);
    expect(listLeads(q("q=Dup Beta")).items.some((r) => r.id === b)).toBe(false);
    expect(listMerges().find((m) => m.id === mergeId)).toMatchObject({ undoable: true, primary_id: a, secondary_id: b });
    expect(db().prepare("SELECT new_id FROM lead_aliases WHERE old_id=?").get(b)).toEqual({ new_id: a });
  });

  test("suppression survives: a merged lead stays do-not-contact if either was", () => {
    const [a, b] = setup();
    const lb = get(b);
    suppressLead(lb, "Asked to stop");
    save(lb);
    const pending = msg(b, { status: "scheduled", sent_at: null });
    expect(previewMerge(a, b)).toMatchObject({ suppressed: true });
    mergeLeads(a, b, { confirm: true });
    const kept = get(a);
    expect(kept.blocked).toBe(true);
    expect(kept.share).toBeUndefined();
    expect(suppressedBy(kept)).toBeTruthy();
    expect(db().prepare("SELECT status FROM messages WHERE id=?").get(pending)).toMatchObject({ status: "cancelled" });
    const [c, d] = setup();
    const lc = get(c);
    suppressLead(lc, "dnc");
    save(lc);
    mergeLeads(c, d, { confirm: true });
    expect(get(c).blocked).toBe(true);
  });

  test("a key suppressed in the list alone (lead not flagged) also blocks the merged lead", () => {
    const [a, b] = setup();
    const email = get(b).profile.email;
    db().prepare("INSERT INTO suppression(key,kind,reason,created_at) VALUES(?,?,?,?)").run(email, "email", "manual", new Date().toISOString());
    expect(get(b).blocked).toBe(false);
    mergeLeads(a, b, { confirm: true });
    expect(get(a).blocked).toBe(true);
  });

  test("the removed lead's old unsubscribe link still suppresses the kept lead", () => {
    const [a, b] = setup();
    const token = unsubscribeToken(b);
    mergeLeads(a, b, { confirm: true });
    expect(unsubscribe(token)).toBe(true);
    expect(get(a).blocked).toBe(true);
  });

  test("sequence steps and enrolments that clash are kept, detached and restorable", () => {
    const [a, b] = setup();
    const seq = "default-demo-outreach";
    const now = new Date().toISOString();
    db().prepare("INSERT INTO lead_sequences(lead_id,sequence_id,started_at) VALUES(?,?,?)").run(a, seq, now);
    db().prepare("INSERT INTO lead_sequences(lead_id,sequence_id,started_at) VALUES(?,?,?)").run(b, seq, now);
    const ma = msg(a, { sequence_id: seq, step: 0 });
    const mb = msg(b, { sequence_id: seq, step: 0 });
    const id = mergeLeads(a, b, { confirm: true });
    expect(db().prepare("SELECT lead_id,sequence_id,step FROM messages WHERE id=?").get(mb)).toEqual({ lead_id: a, sequence_id: null, step: null });
    expect(db().prepare("SELECT lead_id,step FROM messages WHERE id=?").get(ma)).toMatchObject({ lead_id: a, step: 0 });
    expect(db().prepare("SELECT count(*) n FROM lead_sequences WHERE sequence_id=? AND lead_id IN (?,?)").get(seq, a, b)).toMatchObject({ n: 1 });
    undoMerge(id);
    expect(db().prepare("SELECT lead_id,sequence_id,step FROM messages WHERE id=?").get(mb)).toEqual({ lead_id: b, sequence_id: seq, step: 0 });
    expect(db().prepare("SELECT count(*) n FROM lead_sequences WHERE sequence_id=? AND lead_id=?").get(seq, b)).toMatchObject({ n: 1 });
  });

  test("undo restores the removed lead, the kept lead and every moved row", () => {
    const [a, b] = setup({}, { services: "Chimneys" });
    const field = addField({ name: "U" + randomUUID().slice(0, 6), kind: "text" });
    const lb = get(b);
    lb.events = [{ date: "2026-05-01T08:00:00.000Z", text: "Undo me" }];
    save(lb);
    const m = msg(b, { subject: "undo msg" });
    addTask(b, { title: "undo task" });
    setValues(b, { [field]: "keep" });
    addContact(b, { name: "Undo Contact" });
    const original = JSON.stringify({ a: get(a), b: get(b) });
    const idx = db().prepare("SELECT name FROM leads_index WHERE id=?").get(b);
    const mergeId = mergeLeads(a, b, { confirm: true });
    expect(undoMerge(mergeId)).toMatchObject({ restored: b, primaryRestored: true });
    expect(JSON.stringify({ a: get(a), b: get(b) })).toBe(original);
    expect(db().prepare("SELECT name FROM leads_index WHERE id=?").get(b)).toEqual(idx);
    expect(db().prepare("SELECT lead_id FROM messages WHERE id=?").get(m)).toEqual({ lead_id: b });
    expect(db().prepare("SELECT count(*) n FROM tasks WHERE lead_id=? AND title='undo task'").get(b)).toMatchObject({ n: 1 });
    expect(valuesFor(b)[field]).toBe("keep");
    expect(contactsFor(b).map((c) => c.name)).toContain("Undo Contact");
    expect(db().prepare("SELECT 1 FROM lead_aliases WHERE old_id=?").get(b)).toBeUndefined();
    expect(() => undoMerge(mergeId)).toThrow(/already undone/);
    expect(listMerges().find((x) => x.id === mergeId)?.undone_at).toBeTruthy();
  });

  test("undo of a suppression-driven merge lifts only what the merge added; an edited kept lead is left alone", () => {
    const [a, b] = setup();
    const lb = get(b);
    suppressLead(lb, "dnc");
    save(lb);
    const mergeId = mergeLeads(a, b, { confirm: true });
    expect(get(a).blocked).toBe(true);
    undoMerge(mergeId);
    expect(get(a).blocked).toBe(false);
    expect(suppressedBy(get(a))).toBeUndefined();
    expect(get(b).blocked).toBe(true);
    const [c, d] = setup();
    const id2 = mergeLeads(c, d, { confirm: true });
    const kc = get(c);
    kc.tags = ["edited-after"];
    save(kc);
    expect(undoMerge(id2)).toMatchObject({ restored: d, primaryRestored: false });
    expect(get(c).tags).toEqual(["edited-after"]);
    expect(get(d)).toBeTruthy();
  });

  test("a pitch link held by the removed lead moves to a kept lead without one, and is returned on undo", () => {
    const [a, b] = setup();
    const lb = get(b);
    lb.share = { token: "tok-b-" + b, expires: Date.now() + 1e9, tracking: true } as never;
    save(lb);
    const id = mergeLeads(a, b, { confirm: true });
    expect(get(a).share?.token).toBe("tok-b-" + b);
    undoMerge(id);
    expect(get(b).share?.token).toBe("tok-b-" + b);
    expect(get(a).share).toBeUndefined();
  });

  test("files move to the kept lead", () => {
    const [a, b] = setup();
    const asset = randomUUID();
    db().prepare("INSERT INTO assets(id,lead,data) VALUES(?,?,?)").run(asset, b, new Uint8Array([1, 2, 3]));
    mergeLeads(a, b, { confirm: true });
    expect(db().prepare("SELECT lead FROM assets WHERE id=?").get(asset)).toEqual({ lead: a });
  });
});

describe("contact merge", () => {
  test("preview first, fills blanks, repoints calls and tasks, and can be undone", () => {
    const id = mk("CM Co");
    const keep = addContact(id, { name: "Ann", role: "Owner" });
    const drop = addContact(id, { name: "Ann B", phone: "+44 7700 900555", timezone: "Europe/London" });
    logInteraction(id, "call", { outcome: "spoke", contactId: drop });
    addCrmTask(id, { title: "Call Ann", contactId: drop });
    const p = previewContactMerge(id, keep, drop);
    expect(p.result).toMatchObject({ role: "Owner", phone: "+44 7700 900555", timezone: "Europe/London" });
    expect(contactsFor(id)).toHaveLength(2);
    expect(() => mergeContacts(id, keep, drop, {})).toThrow(/confirm/);
    const mid = mergeContacts(id, keep, drop, { confirm: true });
    expect(contactsFor(id)).toHaveLength(1);
    expect(contactsFor(id)[0]).toMatchObject({ id: keep, phone: "+44 7700 900555" });
    expect(interactionsFor(id)[0].contact_id).toBe(keep);
    undoMerge(mid);
    expect(contactsFor(id)).toHaveLength(2);
    expect(contactsFor(id).find((c) => c.id === keep)!.phone).toBe("");
    expect(interactionsFor(id)[0].contact_id).toBe(drop);
  });
  test("a contact of another lead cannot be merged through this one", () => {
    const a = mk("CM A");
    const b = mk("CM B");
    const x = addContact(a, { name: "X" });
    const y = addContact(b, { name: "Y" });
    expect(() => previewContactMerge(a, x, y)).toThrow(/not found/);
    expect(() => previewContactMerge(a, x, x)).toThrow(/different/);
  });
});

describe("lead operations dispatcher", () => {
  test("rejects unknown operations and routes valid ones", () => {
    const id = mk("Dispatch Co");
    expect(() => leadCrmOp(id, { op: "nuke" })).toThrow(/unavailable/);
    leadCrmOp(id, { op: "contact.add", name: "Via op" });
    leadCrmOp(id, { op: "call.log", outcome: "voicemail" });
    leadCrmOp(id, { op: "task.add", title: "From op", due: "2026-08-01" });
    expect(contactsFor(id)).toHaveLength(1);
    expect(interactionsFor(id)).toHaveLength(1);
    expect(crmGet("setup", new URLSearchParams())).toHaveProperty("tags");
    expect(() => crmGet("secrets", new URLSearchParams())).toThrow();
    expect(() => leadCrmOp(id, { op: "contact.update", contactId: randomUUID(), name: "x" })).toThrow(/not found/);
  });
});
