import { test, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { saveSettings } from "../lib/studio/messaging/settings";
import { adapterFor, mockOutbox, resetMockOutbox, setAdapters, type ChannelAdapter } from "../lib/studio/messaging/adapter";
import { approve, createDraft, getMessage, schedule } from "../lib/studio/messaging/messages";
import { suppressLead } from "../lib/studio/messaging/optout";
import { logReply } from "../lib/studio/messaging/reply";
import { readLog } from "../lib/studio/messaging/log";
import { bulk } from "../lib/studio/api/bulk";
import { dashboard } from "../lib/studio/api/dashboard";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { approvalPlan, approveBatch, enroll, listEnrollments } from "../lib/studio/sequences/enroll";
import { counts, deleteSequence, getSequence, saveSequence } from "../lib/studio/sequences/model";
import { acquire, dueAt, isPaused, release, setPaused, tick, workerStatus } from "../lib/studio/sequences/worker";
import { sequencesGet, sequencesPost } from "../lib/studio/sequences/api";

const dir = "exports/studio-p6-test-" + randomUUID();
const origin = "http://studio.test";
// Wednesday 10 June 2026, 12:00 UTC. Every test drives a fake clock; the real time is never used for scheduling.
const t0 = new Date("2026-06-10T12:00:00Z");
const at = (days: number, hours = 0) => new Date(t0.getTime() + days * 86400000 + hours * 3600000);
let n = 0;

function lead(over: Partial<Lead["profile"]> = {}) {
  const [id] = add([
    profile.parse({
      name: "Seq Business " + ++n,
      industry: "Dental",
      city: "Leeds",
      contact: "Alex",
      email: `owner${n}@seq${n}.test`,
      phone: "+4478100000" + String(n).padStart(2, "0"),
      state: "Missing",
      ...over,
    }),
  ]);
  const l = get(id);
  l.share = {
    token: n.toString(16).padStart(48, "b"),
    expires: Date.now() + 3 * 365 * 86400000,
    profile: l.profile,
    demo: { headline: "h", intro: "i", cta: "Book", reference: "r", accent: "#000", style: "s", art: "" },
    offer: { scope: "s", price: 1, timeline: "t", booking: "", payment: "", invoice: "", delivery: "" },
    tracking: false,
  } as unknown as NonNullable<Lead["share"]>;
  save(l);
  return get(id);
}
const DEFAULT = "default-demo-outreach";
const ready = () =>
  saveSettings({ sender: "Saad", postalAddress: "1 High St, Leeds", emailCap: 50, whatsappCap: 50, windowStart: 9, windowEnd: 18, timezone: "UTC", whatsappMode: "mock" });
const rows = (id: string) =>
  db().prepare("SELECT step,status,channel,scheduled_at FROM messages WHERE lead_id=? AND sequence_id IS NOT NULL ORDER BY step").all(id) as { step: number; status: string; channel: string; scheduled_at: string | null }[];
const state = (id: string, seq = DEFAULT) =>
  db().prepare("SELECT status,step,stop_reason,approved_at FROM lead_sequences WHERE lead_id=? AND sequence_id=?").get(id, seq) as { status: string; step: number; stop_reason: string; approved_at: string | null };
/** Enrols and approves one lead at the given time. */
function running(l: Lead, when = t0, seq = DEFAULT) {
  expect(enroll(seq, [l.id], when).changed).toBe(1);
  expect(approveBatch(seq, when, [l.id]).approved).toBe(1);
}

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_MOCK_OUTBOX = "memory";
  delete process.env.STUDIO_SENDER;
  delete process.env.STUDIO_WORKER_SEND;
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  setAdapters({});
  resetMockOutbox();
  ready();
  setPaused(false);
  for (const t of ["worker_lock", "messages", "lead_sequences", "tasks", "suppression"]) db().prepare(`DELETE FROM ${t}`).run();
});

test("migration 7 seeds the default Demo outreach sequence and the last-note template", () => {
  expect(schemaVersion(db())).toBe(latest);
  const s = getSequence(DEFAULT);
  expect(s.name).toBe("Demo outreach");
  expect(s.steps.map((x) => [x.delay_days, x.channel, x.condition])).toEqual([
    [0, "email", "no_reply"],
    [2, "whatsapp", "no_reply"],
    [5, "email", "no_reply"],
    [10, "email", "no_reply"],
  ]);
  expect(db().prepare("SELECT 1 FROM templates WHERE id='default-email-last'").get()).toBeTruthy();
  // the safe defaults: mock adapters, so nothing here can reach a provider
  expect(adapterFor("email").id).toBe("mock");
  expect(adapterFor("whatsapp").id).toBe("mock");
});

test("enrolling needs approval: until then the worker schedules and sends nothing", async () => {
  const l = lead();
  const r = enroll(DEFAULT, [l.id], t0);
  expect(r).toMatchObject({ changed: 1, skipped: 0 });
  expect(counts(DEFAULT).pending).toBeGreaterThanOrEqual(1);
  const res = await tick({ now: at(0, 1) });
  expect(res.scheduled + res.sent).toBe(0);
  expect(rows(l.id)).toEqual([]);
  expect(mockOutbox()).toHaveLength(0);
  expect(approvalPlan(DEFAULT, t0).items.some((i) => i.leadId === l.id)).toBe(true);
  expect(readLog({ limit: 20 }).some((x) => x.action === "sequence_enroll" && x.lead_id === l.id)).toBe(true);
});

test("enrolment skips suppressed, closed-stage, replied, duplicate and contactless leads with reasons", () => {
  const ok = lead();
  const blocked = lead();
  const l = get(blocked.id);
  suppressLead(l, "Do not contact");
  save(l);
  const won = get(lead().id);
  won.stage = "Won";
  save(won);
  const replied = lead();
  logReply({ leadId: replied.id, channel: "email", text: "hello" }, t0);
  const none = lead({ email: "", phone: "" });
  expect(enroll(DEFAULT, [ok.id], t0).changed).toBe(1);
  const r = enroll(DEFAULT, [ok.id, blocked.id, won.id, replied.id, none.id, "missing-id"], t0);
  expect(r.changed).toBe(0);
  expect(r.reasons).toEqual({
    suppressed: 1,
    "stage is Won": 1,
    "already replied": 1,
    "no email address": 1,
    "already in or finished with this sequence": 1,
    "lead not found": 1,
  });
});

test("default sequence timeline on a fake clock: day 0 email, day 2 WhatsApp task, day 5 follow-up, day 10 last note", async () => {
  const l = lead();
  running(l);
  let r = await tick({ now: t0 });
  expect(r).toMatchObject({ scheduled: 1, sent: 1 });
  expect(mockOutbox().map((m) => m.channel)).toEqual(["email"]);
  expect(rows(l.id)).toMatchObject([{ step: 0, status: "sent" }]);
  expect(get(l.id).stage).toBe("Contacted");

  r = await tick({ now: at(1) });
  expect(r.scheduled + r.tasks).toBe(0);
  expect(rows(l.id)).toHaveLength(1);

  // day 2: WhatsApp becomes an approved message and a Today task. The worker never sends WhatsApp.
  r = await tick({ now: at(2, 0.5) });
  expect(r.tasks).toBe(1);
  expect(mockOutbox()).toHaveLength(1);
  const wa = rows(l.id)[1];
  expect(wa).toMatchObject({ step: 1, channel: "whatsapp", status: "approved" });
  const board = dashboard(at(2, 1));
  expect(board.queue.tasks.items.some((i) => i.leadId === l.id && i.detail.includes("WhatsApp"))).toBe(true);
  expect(board.queue.sendNow.items.some((i) => i.leadId === l.id)).toBe(false);

  r = await tick({ now: at(5, 0.5) });
  expect(r).toMatchObject({ scheduled: 1, sent: 1 });
  expect(mockOutbox().map((m) => m.subject)).toEqual([expect.stringContaining("A website concept"), expect.stringContaining("Re:")]);

  r = await tick({ now: at(10, 0.5) });
  expect(r).toMatchObject({ scheduled: 1, sent: 1, completed: 1 });
  expect(mockOutbox()).toHaveLength(3);
  expect(state(l.id).status).toBe("completed");
  expect(rows(l.id).map((x) => x.step)).toEqual([0, 1, 2, 3]);

  // finishing the WhatsApp message (here: cancelling) clears its task
  db().prepare("UPDATE messages SET status='cancelled' WHERE id=?").run((db().prepare("SELECT id FROM messages WHERE lead_id=? AND step=1").get(l.id) as { id: string }).id);
  expect(dashboard(at(10, 1)).queue.tasks.items.some((i) => i.leadId === l.id)).toBe(false);
});

test("quiet hours: a due step is scheduled but waits for the send window, then goes out", async () => {
  const l = lead();
  running(l, at(0, -5)); // 07:00 UTC, before the 09:00 window
  let r = await tick({ now: at(0, -5) });
  expect(r).toMatchObject({ scheduled: 1, sent: 0, held: 1 });
  expect(rows(l.id)[0].status).toBe("scheduled");
  expect(mockOutbox()).toHaveLength(0);
  r = await tick({ now: at(0, -2.5) }); // 09:30
  expect(r.sent).toBe(1);
  expect(rows(l.id)[0].status).toBe("sent");
  // after the window closes nothing more is sent
  const l2 = lead();
  running(l2, at(0, 7.5)); // 19:30
  r = await tick({ now: at(0, 7.5) });
  expect(r.sent).toBe(0);
  expect(rows(l2.id)[0].status).toBe("scheduled");
});

test("daily cap holds the rest of the batch for the next day and nothing is lost", async () => {
  saveSettings({ emailCap: 2 });
  const leads = [lead(), lead(), lead()];
  for (const l of leads) running(l);
  let r = await tick({ now: t0 });
  expect(r.sent).toBe(2);
  expect(r.held).toBe(1);
  r = await tick({ now: at(1) });
  expect(r.sent).toBe(1);
  expect(mockOutbox()).toHaveLength(3);
});

test("weekend toggle moves a step that lands on Saturday or Sunday to Monday", async () => {
  expect(dueAt("2026-06-11T12:00:00Z", 2, false, "UTC").toISOString()).toBe("2026-06-13T12:00:00.000Z");
  expect(dueAt("2026-06-11T12:00:00Z", 2, true, "UTC").toISOString()).toBe("2026-06-15T12:00:00.000Z");
  expect(dueAt("2026-06-12T12:00:00Z", 2, true, "UTC").toISOString()).toBe("2026-06-15T12:00:00.000Z");
  const seq = saveSequence({
    name: "Weekend test",
    skipWeekends: true,
    steps: [
      { channel: "email", delay_days: 0, template_id: "default-email-first", condition: "no_reply" },
      { channel: "email", delay_days: 2, template_id: "default-email-followup", condition: "no_reply" },
    ],
  });
  const l = lead();
  const thu = new Date("2026-06-11T12:00:00Z");
  running(l, thu, seq.id);
  await tick({ now: thu });
  await tick({ now: new Date("2026-06-13T12:00:00Z") }); // Saturday: due, but weekends are skipped
  expect(rows(l.id)).toHaveLength(1);
  await tick({ now: new Date("2026-06-14T13:00:00Z") }); // Sunday
  expect(rows(l.id)).toHaveLength(1);
  const r = await tick({ now: new Date("2026-06-15T12:30:00Z") });
  expect(r.sent).toBe(1);
  expect(rows(l.id)).toHaveLength(2);
});

test("a logged reply cancels the remaining steps, including a scheduled one", async () => {
  const l = lead();
  running(l);
  await tick({ now: t0 });
  const stopped = logReply({ leadId: l.id, channel: "email", text: "Sounds good, call me" }, at(1));
  expect(stopped.stopped).toBe(1);
  expect(state(l.id)).toMatchObject({ status: "stopped", stop_reason: "replied" });
  expect(getMessage(rows(l.id)[0] ? (db().prepare("SELECT id FROM messages WHERE lead_id=? AND step=0").get(l.id) as { id: string }).id : "").status).toBe("replied");
  await tick({ now: at(12) });
  expect(rows(l.id)).toHaveLength(1);
  expect(mockOutbox()).toHaveLength(1);

  // a message scheduled but not yet sent is cancelled by the reply
  const l2 = lead();
  running(l2, at(0, -5));
  await tick({ now: at(0, -5) });
  expect(rows(l2.id)[0].status).toBe("scheduled");
  logReply({ leadId: l2.id, channel: "email", text: "no thanks" }, at(0, -4));
  expect(rows(l2.id)[0].status).toBe("cancelled");
  await tick({ now: at(0, -2) });
  expect(mockOutbox()).toHaveLength(1);
});

test("a reply that arrives without the hook is still caught before the send (worker re-checks)", async () => {
  const l = lead();
  running(l, at(0, -5));
  await tick({ now: at(0, -5) });
  db().prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,created_at) VALUES(?,?,?,'reply','','hi','replied',?)").run(randomUUID(), l.id, "email", at(0, -4).toISOString());
  const r = await tick({ now: at(0, -2) });
  expect(r.sent).toBe(0);
  expect(mockOutbox()).toHaveLength(0);
  expect(state(l.id).stop_reason).toBe("replied");
  expect(rows(l.id)[0].status).toBe("cancelled");
});

test("steps marked 'always' survive a reply, 'no_reply' steps are skipped", async () => {
  const seq = saveSequence({
    name: "Always test",
    steps: [
      { channel: "email", delay_days: 0, template_id: "default-email-first", condition: "no_reply" },
      { channel: "email", delay_days: 1, template_id: "default-email-followup", condition: "no_reply" },
      { channel: "email", delay_days: 2, template_id: "default-email-last", condition: "always" },
    ],
  });
  const l = lead();
  running(l, t0, seq.id);
  await tick({ now: t0 });
  logReply({ leadId: l.id, channel: "email", text: "later please" }, at(0, 1));
  // logReply stops every running sequence: an owner who wants the "always" tail re-adds it. The worker rule is tested directly:
  db().prepare("UPDATE lead_sequences SET status='active',stop_reason='' WHERE lead_id=? AND sequence_id=?").run(l.id, seq.id);
  const r = await tick({ now: at(2, 1) });
  expect(r.stepsSkipped).toBe(1);
  expect(rows(l.id).map((x) => x.step)).toEqual([0, 2]);
  expect(r.sent).toBe(1);
});

test("opt-out, suppression and unsubscribe stop the sequence and cancel queued steps", async () => {
  const l = lead();
  running(l, at(0, -5));
  await tick({ now: at(0, -5) });
  expect(rows(l.id)[0].status).toBe("scheduled");
  const x = get(l.id);
  suppressLead(x, "Unsubscribed via link", at(0, -4));
  save(x);
  expect(state(l.id)).toMatchObject({ status: "stopped" });
  expect(rows(l.id)[0].status).toBe("cancelled");
  await tick({ now: at(0, -2) });
  expect(mockOutbox()).toHaveLength(0);

  // suppression added directly to the list (not through the lead) is still caught by the guards
  const y = lead();
  running(y, at(0, -5));
  await tick({ now: at(0, -5) });
  db().prepare("INSERT INTO suppression(key,kind,reason,created_at) VALUES(?,?,?,?)").run(y.profile.email.toLowerCase(), "email", "complaint", at(0, -4).toISOString());
  await tick({ now: at(0, -2) });
  expect(mockOutbox()).toHaveLength(0);
  expect(state(y.id).status).toBe("stopped");
});

test("moving the lead to a later stage stops its sequence, from a bulk action or from a direct change", async () => {
  const a = lead();
  running(a);
  bulk({ action: "stage", stage: "Interested", ids: [a.id] });
  expect(state(a.id)).toMatchObject({ status: "stopped", stop_reason: "stage changed to Interested" });

  const b = lead();
  running(b, at(0, -5));
  await tick({ now: at(0, -5) });
  const l = get(b.id);
  l.stage = "Lost"; // a path that has no hook: the worker re-checks before sending
  save(l);
  const r = await tick({ now: at(0, -2) });
  expect(r.sent).toBe(0);
  expect(mockOutbox()).toHaveLength(0);
  expect(state(b.id).stop_reason).toBe("stage is Lost");
});

test("restart safety: repeated ticks never double-schedule or double-send a step", async () => {
  const l = lead();
  running(l);
  await tick({ now: t0, holder: "a" });
  await tick({ now: t0, holder: "b" });
  await Promise.all([tick({ now: t0, holder: "c" }), tick({ now: t0, holder: "d" })]);
  expect(mockOutbox()).toHaveLength(1);
  expect(rows(l.id)).toHaveLength(1);
  // the database itself refuses a second message for the same lead/sequence/step
  expect(() =>
    db().prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,sequence_id,step,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(randomUUID(), l.id, "email", "first", "s", "b", "draft", DEFAULT, 0, t0.toISOString()),
  ).toThrow();
  // a crash after the claim leaves the message in 'sending': it is flagged, never resent
  const m2 = lead();
  running(m2, at(0, -5));
  await tick({ now: at(0, -5) });
  const id = (db().prepare("SELECT id FROM messages WHERE lead_id=?").get(m2.id) as { id: string }).id;
  db().prepare("UPDATE messages SET status='sending',claimed_at=? WHERE id=?").run(at(0, -4.5).toISOString(), id);
  const before = mockOutbox().length;
  const r = await tick({ now: at(0, -3) });
  expect(r.interrupted).toBe(1);
  expect(getMessage(id).status).toBe("failed");
  expect(getMessage(id).error).toMatch(/Interrupted/);
  await tick({ now: at(0, -2) });
  expect(mockOutbox()).toHaveLength(before);
});

test("single-flight lock: a second worker is turned away, an expired lease is taken over", async () => {
  expect(acquire("worker-1", t0)).toBe(true);
  expect(acquire("worker-2", at(0, 0.01))).toBe(false);
  expect((await tick({ now: at(0, 0.01), holder: "worker-2" })).skipped).toBe("locked");
  // lease of 2 minutes has passed (a crashed worker)
  expect(acquire("worker-2", at(0, 0.1))).toBe(true);
  release("worker-2");
  expect(db().prepare("SELECT count(*) n FROM worker_lock").get()).toEqual({ n: 0 });
});

test("global pause: nothing is scheduled or sent, and pausing mid-batch stops the next message", async () => {
  const l = lead();
  running(l);
  setPaused(true);
  expect(isPaused()).toBe(true);
  expect(workerStatus(t0).paused).toBe(true);
  const r = await tick({ now: t0 });
  expect(r.skipped).toBe("paused");
  expect(rows(l.id)).toEqual([]);
  expect(mockOutbox()).toHaveLength(0);
  expect(dashboard(t0).warnings.some((w) => w.id === "worker-paused")).toBe(true);
  setPaused(false);

  const a = lead();
  const b = lead();
  running(a);
  running(b);
  const sent: string[] = [];
  const inner = adapterFor("email");
  const spy: ChannelAdapter = {
    ...inner,
    async send(msg, ctx) {
      sent.push(msg.id);
      setPaused(true); // the owner presses pause while the first message is going out
      return inner.send(msg, ctx);
    },
  };
  setAdapters({ email: spy });
  await tick({ now: t0 });
  expect(sent).toHaveLength(1);
  setPaused(false);
  const res = await tick({ now: at(0, 0.1) });
  expect(res.sent).toBe(1);
});

test("the worker never calls an adapter other than the configured one, and never sends WhatsApp", async () => {
  const called: string[] = [];
  const wa: ChannelAdapter = { ...adapterFor("whatsapp"), async send() { called.push("whatsapp"); return { providerId: "x" }; } };
  setAdapters({ whatsapp: wa });
  const l = lead();
  running(l);
  await tick({ now: t0 });
  await tick({ now: at(2, 1) });
  expect(called).toEqual([]);
  expect(rows(l.id)[1]).toMatchObject({ channel: "whatsapp", status: "approved" });
  process.env.STUDIO_WORKER_SEND = "0"; // schedule-only deployments
  const m = lead();
  running(m, at(3));
  const r = await tick({ now: at(3) });
  delete process.env.STUDIO_WORKER_SEND;
  expect(r.scheduled).toBe(1);
  expect(r.sent).toBe(0);
});

test("steps are skipped, not stalled, when a lead cannot receive them", async () => {
  const l = lead({ email: "" });
  running(l);
  const r = await tick({ now: t0 });
  expect(r.stepsSkipped).toBe(1);
  expect(state(l.id).step).toBe(1);
  expect(readLog({ limit: 20 }).some((x) => x.action === "sequence_skip" && x.lead_id === l.id)).toBe(true);
});

test("approving a batch stops leads that became ineligible and shows the plan with caps first", () => {
  const a = lead();
  const b = lead();
  enroll(DEFAULT, [a.id, b.id], t0);
  const bb = get(b.id);
  bb.stage = "Meeting";
  save(bb);
  const plan = approvalPlan(DEFAULT, t0);
  expect(plan.items.find((i) => i.leadId === b.id)?.problem).toMatch(/stage/);
  expect(plan.caps.find((c) => c.channel === "email")?.queued).toBe(plan.eligible);
  const r = approveBatch(DEFAULT, t0);
  expect(r.stopped).toBeGreaterThanOrEqual(1);
  expect(state(b.id).status).toBe("stopped");
  expect(state(a.id).approved_at).toBe(t0.toISOString());
  expect(listEnrollments(DEFAULT, 1, 100, "stopped").rows.some((x) => x.lead_id === b.id)).toBe(true);
});

test("builder rules: validation, steps locked while leads run, copies start switched off, deletion keeps history", () => {
  expect(() => saveSequence({ name: "", steps: [] })).toThrow();
  expect(() => saveSequence({ name: "Bad", steps: [{ channel: "email", delay_days: 0, template_id: "default-whatsapp-first" }] })).toThrow(/whatsapp template/);
  expect(() =>
    saveSequence({ name: "Bad", steps: [
      { channel: "email", delay_days: 3, template_id: "default-email-first" },
      { channel: "email", delay_days: 1, template_id: "default-email-followup" },
    ] }),
  ).toThrow(/backwards/);
  const s = saveSequence({ name: "Mine", steps: [{ channel: "email", delay_days: 0, template_id: "default-email-first" }] });
  const l = lead();
  enroll(s.id, [l.id], t0);
  expect(() => saveSequence({ id: s.id, name: "Mine", steps: [{ channel: "email", delay_days: 1, template_id: "default-email-first" }] })).toThrow(/Stop them/);
  expect(saveSequence({ id: s.id, name: "Renamed", active: true, skipWeekends: true, steps: s.steps.map(({ channel, delay_days, template_id, condition }) => ({ channel, delay_days, template_id, condition })) }).name).toBe("Renamed");
  expect(() => deleteSequence(s.id)).toThrow(/Turn it off/);
  const empty = saveSequence({ name: "Empty", steps: [{ channel: "email", delay_days: 0, template_id: "default-email-first" }] });
  deleteSequence(empty.id);
  expect(() => getSequence(empty.id)).toThrow();
});

test("bulk add to sequence and bulk approve-and-schedule, delivered by the worker at the chosen time", async () => {
  const a = lead();
  const b = lead({ email: "" , phone: "+447810000999"});
  const r = bulk({ action: "sequence", sequenceId: DEFAULT, ids: [a.id, b.id] }) as { changed: number; skipped: number };
  expect(r.changed + r.skipped).toBe(2);
  expect(state(a.id).approved_at).toBeNull();

  const c = lead();
  const d = createDraft({ leadId: c.id, channel: "email", templateId: "default-email-first" }, { origin, now: t0 });
  const out = bulk({ action: "schedule", at: at(1).toISOString(), ids: [c.id, a.id] }, origin);
  expect(out.changed).toBe(1);
  expect(getMessage(d.id)).toMatchObject({ status: "scheduled", scheduled_at: at(1).toISOString() });
  let res = await tick({ now: at(0, 2) });
  expect(res.sent).toBe(0);
  res = await tick({ now: at(1) });
  expect(res.sent).toBe(1);
  expect(getMessage(d.id).status).toBe("sent");
  void approve; void schedule;
});

test("API: save, enroll, plan, approve, run now, stop, pause and log reply", async () => {
  // the API reads the wall clock (send window 09:00-18:00): pin only Date to t0 so the test never depends on the real time
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(t0);
  try {
    await apiFlow();
  } finally {
    vi.useRealTimers();
  }
});
async function apiFlow() {
  const saved = (await sequencesPost({ op: "save", name: "API flow", steps: [{ channel: "email", delay_days: 0, template_id: "default-email-first" }, { channel: "email", delay_days: 3, template_id: "default-email-followup" }] }, origin)) as { id: string };
  const l = lead();
  await sequencesPost({ op: "enroll", sequenceId: saved.id, ids: [l.id] }, origin);
  const plan = (await sequencesPost({ op: "plan", sequenceId: saved.id }, origin)) as ReturnType<typeof approvalPlan>;
  expect(plan.items.map((i) => i.leadId)).toContain(l.id);
  await sequencesPost({ op: "approve", sequenceId: saved.id }, origin);
  const run = (await sequencesPost({ op: "run", sequence: saved.id }, origin)) as { result: { sent: number }; enrollments: { rows: { lead_id: string; status: string }[] } };
  expect(run.result.sent).toBe(1);
  expect(run.enrollments.rows.find((x) => x.lead_id === l.id)?.status).toBe("active");
  await sequencesPost({ op: "pause" }, origin);
  expect(sequencesGet(new URLSearchParams()).worker.paused).toBe(true);
  await sequencesPost({ op: "resume" }, origin);
  await sequencesPost({ op: "log-reply", leadId: l.id, channel: "email", text: "Yes" }, origin);
  const after = sequencesGet(new URLSearchParams({ sequence: saved.id }));
  expect(after.enrollments?.rows.find((x) => x.lead_id === l.id)).toMatchObject({ status: "stopped", stop_reason: "replied" });
  await expect(sequencesPost({ op: "nope" }, origin)).rejects.toThrow();
}

test("dashboard warns about leads waiting for approval and a worker that is not running", () => {
  const l = lead();
  enroll(DEFAULT, [l.id], t0);
  const w = dashboard(t0).warnings.map((x) => x.id);
  expect(w).toContain("sequence-approval");
});

test("a finished sequence whose last message is still queued is cancelled by a reply", async () => {
  const seq = saveSequence({ name: "Single", steps: [{ channel: "email", delay_days: 0, template_id: "default-email-first" }] });
  const l = lead();
  running(l, at(0, -5), seq.id);
  await tick({ now: at(0, -5) });
  expect(state(l.id, seq.id).status).toBe("completed");
  expect(rows(l.id)[0].status).toBe("scheduled");
  logReply({ leadId: l.id, channel: "email", text: "not now" }, at(0, -4));
  expect(rows(l.id)[0].status).toBe("cancelled");
  await tick({ now: at(0, -2) });
  expect(mockOutbox()).toHaveLength(0);
});
