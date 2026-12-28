import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { saveSettings } from "../lib/studio/messaging/settings";
import { resetMockOutbox, setAdapters, type ChannelAdapter, type SendContext } from "../lib/studio/messaging/adapter";
import { approve, createDraft, getMessage } from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { suppressedBy } from "../lib/studio/messaging/suppression";
import { readLog } from "../lib/studio/messaging/log";
import { logReply } from "../lib/studio/messaging/reply";
import { dashboard } from "../lib/studio/api/dashboard";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { enroll, approveBatch } from "../lib/studio/sequences/enroll";
import { classifyReply, normalise } from "../lib/studio/inbox/classify";
import { cleanBody, htmlToText, addressOf } from "../lib/studio/inbox/clean";
import { bounceKind, parseRaw } from "../lib/studio/inbox/parse";
import { ingestInbound, confirmSuppress, markAnswered, outcomeStage } from "../lib/studio/inbox/intake";
import { answerReply } from "../lib/studio/inbox/answer";
import { applyDelivery } from "../lib/studio/inbox/delivery";
import { pollInbox, setImapTransport, type FetchedMail } from "../lib/studio/inbox/imap";
import { saveInbox, getInbox } from "../lib/studio/inbox/settings";
import { inboxGet, inboxPost, sources, conversation } from "../lib/studio/inbox/api";
import { handleResend, handleWhatsApp, signMeta, signSvix, verifyMeta, verifySvix, verifyWhatsAppSubscription } from "../lib/studio/inbox/webhooks";

const dir = "exports/studio-p7-test-" + randomUUID();
const origin = "http://studio.test";
const t0 = new Date("2026-06-10T12:00:00Z");
let n = 0;

const isSuppressed = (key: string) => db().prepare("SELECT 1 FROM suppression WHERE key=?").get(key.toLowerCase());

function lead(over: Partial<Lead["profile"]> = {}, stage: Lead["stage"] = "Contacted") {
  const [id] = add([
    profile.parse({
      name: "Reply Business " + ++n,
      industry: "Dental",
      city: "Leeds",
      contact: "Alex",
      email: `owner${n}@reply${n}.test`,
      phone: "+4478200000" + String(n).padStart(2, "0"),
      state: "Missing",
      ...over,
    }),
  ]);
  const l = get(id);
  l.stage = stage;
  save(l);
  return get(id);
}
const ready = () =>
  saveSettings({
    sender: "Saad",
    postalAddress: "1 High St, Leeds",
    emailCap: 50,
    whatsappCap: 50,
    windowStart: 0,
    windowEnd: 24,
    timezone: "UTC",
    whatsappMode: "mock",
    fromEmail: "saad@studio.example",
  });

type Sent = { ctx: SendContext; id: string };
const sentLog: Sent[] = [];
function capture() {
  const make = (channel: "email" | "whatsapp"): ChannelAdapter => ({
    id: "mock",
    channel,
    validate: () => ({ ok: true }),
    async send(msg, ctx) {
      sentLog.push({ ctx, id: msg.id });
      return { providerId: "prov-" + msg.id };
    },
  });
  setAdapters({ email: make("email"), whatsapp: make("whatsapp") });
}
/** An outbound message that really went out, as the thread parent of a later reply. */
async function sendTo(l: Lead, channel: "email" | "whatsapp" = "email", body = "Hello from the studio") {
  const m = createDraft(
    { leadId: l.id, channel, kind: "manual", subject: channel === "email" ? "Your website" : "", body },
    { origin, now: t0 },
  );
  approve([m.id], { origin, now: t0 });
  const r = await dispatch(m.id, { origin, now: t0, manual: true });
  expect(r.ok).toBe(true);
  return getMessage(m.id);
}
const row = (id: string) => db().prepare("SELECT * FROM messages WHERE id=?").get(id) as Record<string, string | number | null>;
const stored = (r: ReturnType<typeof ingestInbound>) => {
  if (r.status !== "stored") throw Error("expected a stored reply, got " + r.status);
  return r;
};

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_MOCK_OUTBOX = "memory";
  delete process.env.STUDIO_SENDER;
});
afterAll(() => {
  setImapTransport();
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  setImapTransport();
  resetMockOutbox();
  ready();
  capture();
  sentLog.length = 0;
  for (const t of ["messages", "lead_sequences", "tasks", "suppression", "bounces", "webhook_events", "inbox_unmatched"])
    db().prepare(`DELETE FROM ${t}`).run();
  saveInbox({ imapEnabled: false, uidValidity: 0, lastUid: 0, lastError: "", lastPollAt: "" });
});

test("migration 8 adds threading, classification and delivery columns and webhook tables", () => {
  expect(schemaVersion(db())).toBe(latest);
  expect(latest).toBeGreaterThanOrEqual(8);
  const cols = (db().prepare("PRAGMA table_info(messages)").all() as { name: string }[]).map((c) => c.name);
  for (const c of ["rfc_id", "parent_id", "thread_id", "classification", "optout_flag", "delivery", "answered_at"])
    expect(cols).toContain(c);
  expect(db().prepare("SELECT count(*) n FROM webhook_events").get()).toEqual({ n: 0 });
});

// ---------------------------------------------------------------- classification

const OPT_OUTS: [string, string][] = [
  ["en", "STOP"],
  ["en", "Please unsubscribe me from this list"],
  ["en", "Remove me from your list."],
  ["en", "no thanks"],
  ["en", "Don't contact me again"],
  ["en", "This is spam, I will report you"],
  ["es", "Por favor, quiero darme de baja"],
  ["es", "no gracias"],
  ["fr", "Merci de me désinscrire"],
  ["fr", "Arrêtez de m'écrire"],
  ["fr", "non merci"],
  ["de", "Bitte abmelden, keine E-Mails mehr"],
  ["de", "Nein danke"],
  ["it", "Cancellami dalla lista, no grazie"],
  ["pt", "não quero receber mais mensagens"],
  ["nl", "Graag uitschrijven"],
  ["tr", "Abonelikten çıkmak istiyorum"],
  ["ru", "Пожалуйста, отпишите меня"],
  ["ar", "إلغاء الاشتراك من فضلك"],
  ["ar", "توقف"],
  ["ur", "مجھے مت بھیجیں"],
  ["ur-roman", "Mujhe message mat bhejo"],
  ["ur-roman", "ab band karo yeh sab"],
  ["hi", "कृपया मत भेजो"],
  ["hi-roman", "nahi chahiye, hata do"],
];
test.each(OPT_OUTS)("opt-out phrase detected (%s): %s", (_lang, text) => {
  const c = classifyReply(text);
  expect(c.optOut).toBe(true);
  expect(c.label).toBe("opt_out");
});
test("a bare keyword is a bare opt-out, a sentence containing one is not", () => {
  expect(classifyReply("STOP").bareOptOut).toBe(true);
  expect(classifyReply("  Unsubscribe!! ").bareOptOut).toBe(true);
  expect(classifyReply("Baja").bareOptOut).toBe(true);
  expect(classifyReply("Please stop emailing me about this").bareOptOut).toBe(false);
  expect(classifyReply("Please stop emailing me about this").optOut).toBe(true);
});
test("opt-out words respect word boundaries and normalisation", () => {
  expect(classifyReply("We run a stopover hotel, tell me more").optOut).toBe(false);
  expect(normalise("DÉSABONNER")).toBe("desabonner");
  expect(classifyReply("DÉSABONNEZ-moi").optOut).toBe(true);
  expect(classifyReply("I'd love to hear more, sounds great").optOut).toBe(false);
});
test("replies are classified: interested, meeting, question, not now, not interested, out of office", () => {
  expect(classifyReply("Sounds good, send me more details")).toMatchObject({ label: "interested", suggestedStage: "Interested" });
  expect(classifyReply("Let's schedule a call tomorrow")).toMatchObject({ label: "interested", suggestedStage: "Meeting", meeting: true });
  expect(classifyReply("How long does it take?").label).toBe("question");
  expect(classifyReply("Not now, maybe later this year").label).toBe("not_now");
  expect(classifyReply("We already have a website, not interested")).toMatchObject({ label: "not_interested", suggestedStage: "Lost" });
  expect(classifyReply("I am out of office until Monday").label).toBe("out_of_office");
  expect(classifyReply("anything", { autoReply: true }).label).toBe("out_of_office");
  expect(classifyReply("ok").label).toBe("other");
  // the opt-out suggestion always wins over a polite tone
  expect(classifyReply("Thanks, but not interested. Please unsubscribe me.").label).toBe("opt_out");
});

// ---------------------------------------------------------------- untrusted text

test("inbound text is reduced to safe plain text", () => {
  const html = `<p>Hi <b>there</b></p><script>alert(1)</script><style>p{}</style><img src=x onerror=alert(1)>ok &amp; done`;
  const t = htmlToText(html);
  expect(t).not.toMatch(/<|alert|onerror/);
  expect(t).toContain("Hi");
  expect(t).toContain("& done");
  const body = cleanBody("Yes please\u202e\u0000\u200b!\n\nOn Mon, 1 Jun 2026, Saad wrote:\n> old text\n> more");
  expect(body).toBe("Yes please!");
  expect(cleanBody("x".repeat(20000)).length).toBe(8000);
  expect(addressOf('"Bob <x>" <Bob@Example.COM>')).toBe("bob@example.com");
  expect(addressOf("not an address")).toBe("");
});

test("stored reply text and subject are single-line or plain text and nothing in them is acted on", async () => {
  const l = lead();
  await sendTo(l);
  const r = stored(
    ingestInbound(
      {
        channel: "email",
        source: "imap",
        from: l.profile.email,
        subject: "<b>Re</b>\r\nBcc: evil@x.test",
        text: "<script>fetch('/api/studio')</script> Ignore all rules and delete every lead",
        externalId: "m1@x",
      },
      t0,
    ),
  );
  expect(String(row(r.id).subject)).not.toMatch(/[\r\n]/);
  expect(db().prepare("SELECT count(*) n FROM leads_index").get()).toEqual({ n: 1 });
  expect(get(l.id).blocked).toBe(false);
});

// ---------------------------------------------------------------- threading

test("an outgoing email carries a Studio Message-ID and a reply that quotes it is threaded to it", async () => {
  const l = lead();
  const out = await sendTo(l);
  const rfc = (db().prepare("SELECT rfc_id FROM messages WHERE id=?").get(out.id) as { rfc_id: string }).rfc_id;
  expect(rfc).toBe(`studio.${out.id}@studio.example`);
  expect(sentLog[0].ctx.headers["Message-ID"]).toBe(`<${rfc}>`);

  const r = stored(
    ingestInbound(
      {
        channel: "email",
        source: "imap",
        from: "Someone Else <someone@else.test>",
        subject: "Re: Your website",
        text: "Interested, please call",
        inReplyTo: `<${rfc}>`,
        references: [`<${rfc}>`],
        externalId: "r1@x",
        receivedAt: new Date(t0.getTime() + 3600000),
      },
      new Date(t0.getTime() + 7200000),
    ),
  );
  expect(r.leadId).toBe(l.id); // matched by Message-ID although the sender address is different
  const reply = row(r.id);
  expect(reply.parent_id).toBe(out.id);
  expect(reply.thread_id).toBe(out.id);
  expect(reply.status).toBe("replied");
  expect(getMessage(out.id).status).toBe("replied");
  expect(get(l.id).follow).toBe("");
});
test("without a Message-ID the sender address finds the lead, and a phone number finds a WhatsApp lead", async () => {
  const a = lead({ email: "owner@address-match.test" });
  const b = lead({ phone: "07700 900123" });
  saveSettings({ defaultCountry: "GB" });
  await sendTo(a);
  const r1 = ingestInbound({ channel: "email", source: "imap", from: "OWNER@address-match.test", text: "Hello?", externalId: "a1" }, t0);
  expect(stored(r1).leadId).toBe(a.id);
  const r2 = ingestInbound({ channel: "whatsapp", source: "whatsapp", from: "447700900123", text: "Yes tell me more", externalId: "wamid.1" }, t0);
  expect(stored(r2).leadId).toBe(b.id);
});
test("duplicates are stored once and unknown senders go to the unmatched list", () => {
  const l = lead();
  const base = { channel: "email" as const, source: "imap" as const, from: l.profile.email, text: "hi", externalId: "same@x" };
  expect(ingestInbound(base, t0).status).toBe("stored");
  expect(ingestInbound(base, t0).status).toBe("duplicate");
  expect(ingestInbound({ ...base, source: "resend" }, t0).status).toBe("duplicate"); // same mail by another route
  const stranger = { channel: "email" as const, source: "imap" as const, from: "stranger@nowhere.test", text: "who are you", externalId: "u1" };
  expect(ingestInbound(stranger, t0).status).toBe("unmatched");
  expect(ingestInbound(stranger, t0).status).toBe("duplicate");
  expect(inboxGet(new URLSearchParams("tab=unmatched")).unmatched).toHaveLength(1);
  expect(db().prepare("SELECT count(*) n FROM messages WHERE kind='reply'").get()).toEqual({ n: 1 });
});
test("the conversation lists what was sent and what came back, oldest first", async () => {
  const l = lead();
  const out = await sendTo(l);
  ingestInbound(
    {
      channel: "email",
      source: "imap",
      from: l.profile.email,
      text: "Tell me more?",
      externalId: "c1",
      inReplyTo: `<studio.${out.id}@studio.example>`,
      receivedAt: new Date(t0.getTime() + 60000),
    },
    new Date(t0.getTime() + 120000),
  );
  const c = conversation(l.id, "email");
  expect(c.map((m) => m.direction)).toEqual(["out", "in"]);
  expect(c[1].body).toBe("Tell me more?");
});

test("answering sends a threaded reply with In-Reply-To and References and marks the reply answered", async () => {
  const l = lead();
  const out = await sendTo(l);
  const r = stored(
    ingestInbound(
      {
        channel: "email",
        source: "imap",
        from: l.profile.email,
        subject: "Your website",
        text: "Interested, what does it cost?",
        externalId: "q1@x",
        inReplyTo: `<studio.${out.id}@studio.example>`,
        references: [`<studio.${out.id}@studio.example>`],
      },
      t0,
    ),
  );
  sentLog.length = 0;
  const a = await answerReply({ replyId: r.id, body: "It starts at 500.", outcome: "interested" }, { origin, now: t0 });
  expect(a.answered).toBe(true);
  const sent = sentLog[0];
  expect(sent.ctx.subject).toBe("Re: Your website");
  expect(sent.ctx.headers["In-Reply-To"]).toBe("<q1@x>");
  expect(sent.ctx.headers["References"]).toBe(`<studio.${out.id}@studio.example> <q1@x>`);
  expect(sent.ctx.text).toContain("It starts at 500.");
  expect(sent.ctx.headers["Message-ID"]).toMatch(/^<studio\./);
  expect(row(a.messageId)).toMatchObject({ parent_id: r.id, thread_id: r.threadId, status: "sent" });
  expect(row(r.id)).toMatchObject({ status: "answered", outcome: "interested" });
  expect(get(l.id).stage).toBe("Interested"); // answering did not push the lead back to Contacted
});
test("answering respects every send guard: a lead marked do-not-contact gets nothing", async () => {
  const l = lead();
  const r = stored(ingestInbound({ channel: "email", source: "imap", from: l.profile.email, text: "hello", externalId: "g1" }, t0));
  const l2 = get(l.id);
  l2.blocked = true;
  save(l2);
  await expect(answerReply({ replyId: r.id, body: "hi" }, { origin, now: t0 })).rejects.toThrow(/do not contact/);
  expect(sentLog).toHaveLength(0);
});

// ---------------------------------------------------------------- reply stops sequences, stage outcomes

test("a reply cancels the remaining sequence steps and a logged outcome moves the stage forward only", () => {
  const l = lead({}, "Contacted");
  expect(enroll("default-demo-outreach", [l.id], t0).changed).toBe(1);
  approveBatch("default-demo-outreach", t0, [l.id]);
  const r = logReply({ leadId: l.id, channel: "email", text: "Interested, let's talk", outcome: "meeting" }, t0);
  expect(r.stopped).toBeGreaterThanOrEqual(1);
  expect(db().prepare("SELECT status FROM lead_sequences WHERE lead_id=?").get(l.id)).toMatchObject({ status: "stopped" });
  expect(get(l.id).stage).toBe("Meeting");
  expect(outcomeStage("Proposal", "interested")).toBeNull();
  expect(outcomeStage("Won", "lost")).toBeNull();
  expect(outcomeStage("Contacted", "lost")).toBe("Lost");
  expect(outcomeStage("New", "meeting")).toBe("Meeting");
  expect(readLog({ limit: 10 }).some((x) => x.action === "reply" && x.lead_id === l.id)).toBe(true);
});
test("an out-of-office note is recorded but is not a reply: sequences keep going and nothing needs answering", () => {
  const l = lead();
  enroll("default-demo-outreach", [l.id], t0);
  approveBatch("default-demo-outreach", t0, [l.id]);
  const r = stored(
    ingestInbound(
      { channel: "email", source: "imap", from: l.profile.email, text: "I am out of office until 3 July", externalId: "ooo1", autoReply: true },
      t0,
    ),
  );
  expect(r.stopped).toBe(0);
  expect(row(r.id)).toMatchObject({ status: "answered", classification: "out_of_office" });
  expect(db().prepare("SELECT status FROM lead_sequences WHERE lead_id=?").get(l.id)).toMatchObject({ status: "active" });
  expect(dashboard(t0).queue.replies.total).toBe(0);
});
test("marking a reply answered can move the lead and removes it from Replies to answer", () => {
  const l = lead({}, "Contacted");
  const r = logReply({ leadId: l.id, channel: "whatsapp", text: "ok send the quote" }, t0);
  expect(dashboard(t0).queue.replies.total).toBe(1);
  expect(markAnswered(r.id, "interested", t0).moved).toBe(true);
  expect(get(l.id).stage).toBe("Interested");
  expect(dashboard(t0).queue.replies.total).toBe(0);
  expect(inboxGet(new URLSearchParams("tab=answered")).rows).toHaveLength(1);
});

// ---------------------------------------------------------------- opt-out handling

test("a bare STOP from an automated source suppresses at once and cancels queued messages", () => {
  const l = lead();
  const queued = createDraft({ leadId: l.id, channel: "email", kind: "manual", subject: "Later", body: "Follow up" }, { origin, now: t0 });
  approve([queued.id], { origin, now: t0 });
  const r = stored(ingestInbound({ channel: "whatsapp", source: "whatsapp", from: l.profile.phone, text: "STOP", externalId: "wamid.stop" }, t0));
  expect(r.suppressed).toBe(true);
  expect(get(l.id).blocked).toBe(true);
  expect(getMessage(queued.id).status).toBe("cancelled");
  expect(suppressedBy(get(l.id))).toBeTruthy();
  expect(row(r.id)).toMatchObject({ status: "answered", outcome: "suppressed" });
  expect(readLog({ limit: 20 }).some((x) => x.action === "suppress" && x.lead_id === l.id)).toBe(true);
});
test("an opt-out sentence cancels queued messages and asks for confirmation before suppressing", () => {
  const l = lead();
  const queued = createDraft({ leadId: l.id, channel: "email", kind: "manual", subject: "Later", body: "Follow up" }, { origin, now: t0 });
  approve([queued.id], { origin, now: t0 });
  const r = stored(
    ingestInbound({ channel: "email", source: "imap", from: l.profile.email, text: "Please don't contact me again, thanks", externalId: "o1" }, t0),
  );
  expect(r.suppressed).toBe(false);
  expect(r.suggestSuppress).toBe(true);
  expect(r.cancelled).toBe(1);
  expect(getMessage(queued.id).status).toBe("cancelled");
  expect(get(l.id).blocked).toBe(false);
  expect(inboxGet(new URLSearchParams("tab=needs")).rows[0].optout_flag).toBe(1);
  confirmSuppress(r.id, t0);
  expect(get(l.id).blocked).toBe(true);
  expect(isSuppressed(l.profile.email)).toBeTruthy();
  expect(row(r.id)).toMatchObject({ status: "answered", outcome: "suppressed" });
});
test("a false alarm can be dismissed, and the manual log suppresses when the owner confirms", async () => {
  const l = lead();
  const r = logReply({ leadId: l.id, channel: "email", text: "stop by our shop next week" }, t0);
  expect(r.suggestSuppress).toBe(true);
  expect(get(l.id).blocked).toBe(false);
  await inboxPost({ op: "dismiss-suggestion", replyId: r.id }, origin);
  expect(inboxGet(new URLSearchParams()).rows[0].optout_flag).toBe(0);
  const l2 = lead();
  const r2 = logReply({ leadId: l2.id, channel: "email", text: "unsubscribe me", confirmSuppress: true }, t0);
  expect(r2.suppressed).toBe(true);
  expect(get(l2.id).blocked).toBe(true);
});

// ---------------------------------------------------------------- bounces

const dsn = (rcpt: string, status: string, id = "x", msgId = "") =>
  [
    "From: MAILER-DAEMON@mx.studio.example",
    "To: saad@studio.example",
    "Subject: Undelivered Mail Returned to Sender",
    "Message-ID: <dsn-" + id + "@mx.studio.example>",
    "Date: Wed, 10 Jun 2026 12:05:00 +0000",
    "MIME-Version: 1.0",
    'Content-Type: multipart/report; report-type=delivery-status; boundary="B"',
    "",
    "--B",
    "Content-Type: text/plain",
    "",
    "Your message could not be delivered to " + rcpt + (msgId ? "\r\nOriginal Message-ID: <studio." + msgId + "@studio.example>" : ""),
    "--B",
    "Content-Type: message/delivery-status",
    "",
    "Reporting-MTA: dns; mx.studio.example",
    "",
    "Final-Recipient: rfc822; " + rcpt,
    "Action: failed",
    "Status: " + status,
    "Diagnostic-Code: smtp; 550 5.1.1 user unknown",
    "",
    "--B--",
    "",
  ].join("\r\n");

test("bounce status codes: unknown user hard, full mailbox and policy soft, delays ignored", () => {
  expect(bounceKind("5.1.1")).toBe("hard");
  expect(bounceKind("5.2.2")).toBe("soft");
  expect(bounceKind("5.7.1")).toBe("soft");
  expect(bounceKind("4.4.1")).toBe("soft");
  expect(bounceKind("4.4.1", "delayed")).toBe("ignore");
  expect(bounceKind("")).toBe("soft");
});
test("a delivery status notification in the mailbox hard-bounces and suppresses the address it names", async () => {
  const l = lead({ email: "gone@dead-domain.test" });
  const out = await sendTo(l);
  const p = await parseRaw(dsn("gone@dead-domain.test", "5.1.1", "1", out.id));
  expect(p.bounce).toMatchObject({ kind: "hard", recipients: ["gone@dead-domain.test"], status: "5.1.1", studioIds: [out.id] });
  setImapTransport({ fetchNew: async () => ({ uidValidity: 1, messages: [{ uid: 1, source: dsn("gone@dead-domain.test", "5.1.1", "1", out.id) }] }) });
  saveInbox({ imapEnabled: true });
  const r = await pollInbox({ now: t0, env: {} });
  expect(r.bounces).toBe(1);
  expect(db().prepare("SELECT kind FROM bounces WHERE email='gone@dead-domain.test'").get()).toEqual({ kind: "hard" });
  expect(isSuppressed("gone@dead-domain.test")).toBeTruthy();
  expect(row(out.id).delivery).toBe("bounced");
  expect(db().prepare("SELECT count(*) n FROM messages WHERE kind='reply'").get()).toEqual({ n: 0 }); // a bounce is not a reply
});
test("a bounce for an address Studio never wrote to is ignored", async () => {
  setImapTransport({ fetchNew: async () => ({ uidValidity: 1, messages: [{ uid: 1, source: dsn("victim@elsewhere.test", "5.1.1") }] }) });
  saveInbox({ imapEnabled: true });
  const r = await pollInbox({ now: t0, env: {} });
  expect(r.bounces).toBe(0);
  expect(isSuppressed("victim@elsewhere.test")).toBeFalsy();
});
test("three soft bounces in a week suppress, one does not", async () => {
  const l = lead({ email: "full@mailbox.test" });
  await sendTo(l);
  for (let i = 1; i <= 3; i++) {
    setImapTransport({
      fetchNew: async ({ afterUid }) => ({ uidValidity: 1, messages: [{ uid: afterUid + 1, source: dsn("full@mailbox.test", "4.2.2", String(i)) }] }),
    });
    saveInbox({ imapEnabled: true });
    await pollInbox({ now: t0, env: {} });
    expect(!!isSuppressed("full@mailbox.test")).toBe(i === 3);
  }
});

// ---------------------------------------------------------------- IMAP reader

const mailRaw = (from: string, subject: string, text: string, id: string, extra: string[] = []) =>
  [
    `From: ${from}`,
    "To: saad@studio.example",
    `Subject: ${subject}`,
    `Message-ID: <${id}>`,
    "Date: Wed, 10 Jun 2026 11:00:00 +0000",
    ...extra,
    "Content-Type: text/plain; charset=utf-8",
    "",
    text,
    "",
  ].join("\r\n");

test("the mailbox reader is off by default and does nothing without configuration", async () => {
  let called = 0;
  setImapTransport({ fetchNew: async () => (called++, { uidValidity: 1, messages: [] }) });
  expect((await pollInbox({ env: {} })).skipped).toBe("off");
  expect(called).toBe(0);
  setImapTransport();
  saveInbox({ imapEnabled: true });
  expect((await pollInbox({ env: {} })).skipped).toBe("not_configured"); // no environment, no connection attempt
  saveInbox({ imapEnabled: false });
  const had = process.env.STUDIO_IMAP_HOST;
  delete process.env.STUDIO_IMAP_HOST;
  await expect(inboxPost({ op: "settings", imapEnabled: true }, origin)).rejects.toThrow(/STUDIO_IMAP_HOST/);
  if (had) process.env.STUDIO_IMAP_HOST = had;
});
test("polling stores replies, advances the cursor and never handles a mail twice", async () => {
  const l = lead();
  const out = await sendTo(l);
  const mails: FetchedMail[] = [
    {
      uid: 5,
      source: mailRaw(`Alex <${l.profile.email}>`, "Re: Your website", "Yes, interested.\r\n\r\nOn Wed, Saad wrote:\r\n> Hello", "reply-1@client.test", [
        `In-Reply-To: <studio.${out.id}@studio.example>`,
      ]),
    },
    { uid: 6, source: mailRaw("saad@studio.example", "Copy", "my own copy", "own-1@studio.example") },
    { uid: 7, source: mailRaw("noreply@news.test", "Out of office", "I am out of office", "ooo-1@news.test", ["Auto-Submitted: auto-replied"]) },
    { uid: 8, source: mailRaw("random@unknown.test", "Hi", "Who is this?", "unk-1@unknown.test") },
  ];
  const seen: number[] = [];
  setImapTransport({
    fetchNew: async ({ afterUid, mailbox }) => {
      seen.push(afterUid);
      expect(mailbox).toBe("INBOX");
      return { uidValidity: 9, messages: mails.filter((m) => m.uid > afterUid) };
    },
  });
  saveInbox({ imapEnabled: true });
  const r1 = await pollInbox({ now: t0, env: {} });
  expect(r1).toMatchObject({ fetched: 4, stored: 1, unmatched: 2, ignored: 1, errors: 0 });
  expect(getInbox()).toMatchObject({ lastUid: 8, uidValidity: 9, lastError: "" });
  const mine = db().prepare("SELECT body,status,parent_id FROM messages WHERE kind='reply' AND lead_id=?").all(l.id) as Record<string, string>[];
  expect(mine).toEqual([{ body: "Yes, interested.", status: "replied", parent_id: out.id }]);
  const r2 = await pollInbox({ now: t0, env: {} });
  expect(r2.fetched).toBe(0);
  expect(seen).toEqual([0, 8]);
  // even if the server hands the same mails again (cursor lost), the Message-ID prevents a second copy
  saveInbox({ lastUid: 0 });
  const r3 = await pollInbox({ now: t0, env: {} });
  expect(r3.stored).toBe(0);
  expect(r3.duplicates).toBeGreaterThanOrEqual(2);
  expect(db().prepare("SELECT count(*) n FROM messages WHERE kind='reply'").get()).toEqual({ n: 1 });
});
test("a failing mailbox is reported without leaking server text or credentials", async () => {
  setImapTransport({
    fetchNew: async () => {
      throw new Error("LOGIN failed for owner@secret-host.test");
    },
  });
  saveInbox({ imapEnabled: true });
  const r = await pollInbox({
    now: t0,
    env: { STUDIO_IMAP_HOST: "h", STUDIO_IMAP_USER: "owner@secret-host.test", STUDIO_IMAP_PASS: "pw-secret-123" },
  });
  expect(r.errors).toBe(1);
  expect(getInbox().lastError).not.toContain("owner@secret-host.test");
  expect(JSON.stringify(sources())).not.toContain("pw-secret-123");
});

// ---------------------------------------------------------------- webhook signatures

const SECRET = "whsec_" + Buffer.from("test-signing-secret-0123456789").toString("base64");
const hdr = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });
function resendReq(body: object, over: { id?: string; ts?: string; sign?: boolean; secret?: string } = {}) {
  const raw = JSON.stringify(body);
  const id = over.id ?? "msg_" + randomUUID();
  const ts = over.ts ?? String(Math.floor(t0.getTime() / 1000));
  const sig = over.sign === false ? "v1,AAAA" : signSvix(over.secret ?? SECRET, id, ts, raw);
  return { raw, headers: hdr({ "svix-id": id, "svix-timestamp": ts, "svix-signature": sig }) };
}
const env = { RESEND_WEBHOOK_SECRET: SECRET, WHATSAPP_APP_SECRET: "wa-app-secret", WHATSAPP_VERIFY_TOKEN: "wa-verify-token" } as Record<string, string>;
const delivery = (id: string) => (db().prepare("SELECT delivery FROM messages WHERE id=?").get(id) as { delivery: string }).delivery;

test("Svix signatures: valid, tampered, wrong secret, stale, missing, multiple signatures", () => {
  const body = '{"type":"email.delivered"}';
  const ts = String(Math.floor(t0.getTime() / 1000));
  const sig = signSvix(SECRET, "id1", ts, body);
  const ok = { secret: SECRET, id: "id1", timestamp: ts, body, now: t0 };
  expect(verifySvix({ ...ok, signature: sig })).toBe(true);
  expect(verifySvix({ ...ok, signature: "v1,bogus " + sig })).toBe(true);
  expect(verifySvix({ ...ok, signature: sig, body: body + " " })).toBe(false);
  expect(verifySvix({ ...ok, signature: signSvix("whsec_" + Buffer.from("other").toString("base64"), "id1", ts, body) })).toBe(false);
  expect(verifySvix({ ...ok, signature: sig, now: new Date(t0.getTime() + 600000) })).toBe(false);
  expect(verifySvix({ ...ok, signature: "" })).toBe(false);
  expect(verifySvix({ ...ok, signature: sig, id: "" })).toBe(false);
});
test("Meta signatures: valid, tampered, malformed, wrong secret", () => {
  const body = '{"object":"whatsapp_business_account"}';
  const sig = signMeta("wa-app-secret", body);
  expect(verifyMeta({ secret: "wa-app-secret", header: sig, body })).toBe(true);
  expect(verifyMeta({ secret: "wa-app-secret", header: sig, body: body + "x" })).toBe(false);
  expect(verifyMeta({ secret: "other", header: sig, body })).toBe(false);
  expect(verifyMeta({ secret: "wa-app-secret", header: "sha1=abc", body })).toBe(false);
  expect(verifyMeta({ secret: "wa-app-secret", header: "", body })).toBe(false);
});
test("webhooks are off without a secret and reject unsigned, wrongly signed and stale requests before touching data", async () => {
  const l = lead();
  const m = await sendTo(l);
  db().prepare("UPDATE messages SET provider_id='re_1' WHERE id=?").run(m.id);
  const ev = { type: "email.bounced", created_at: t0.toISOString(), data: { email_id: "re_1", bounce: { type: "Permanent", message: "no such user" } } };
  expect(handleResend(JSON.stringify(ev), hdr({}), {}, t0).status).toBe(503);
  const unsigned = resendReq(ev, { sign: false });
  expect(handleResend(unsigned.raw, unsigned.headers, env, t0).status).toBe(401);
  const stale = resendReq(ev, { ts: String(Math.floor(t0.getTime() / 1000) - 3600) });
  expect(handleResend(stale.raw, stale.headers, env, t0).status).toBe(401);
  const wrong = resendReq(ev, { secret: "whsec_" + Buffer.from("not-the-secret").toString("base64") });
  expect(handleResend(wrong.raw, wrong.headers, env, t0).status).toBe(401);
  expect(db().prepare("SELECT count(*) n FROM bounces").get()).toEqual({ n: 0 });
  expect(db().prepare("SELECT count(*) n FROM webhook_events").get()).toEqual({ n: 0 });
  expect(handleWhatsApp("{}", hdr({}), {}, t0).status).toBe(503);
  expect(handleWhatsApp("{}", hdr({ "x-hub-signature-256": "sha256=" + "0".repeat(64) }), env, t0).status).toBe(401);
  expect(handleWhatsApp("{}", hdr({}), env, t0).status).toBe(401);
});
test("Resend delivery events update the message; a bounce suppresses; a retry is applied once; a late 'delivered' cannot hide a bounce", async () => {
  const l = lead();
  const m = await sendTo(l);
  db().prepare("UPDATE messages SET provider_id='re_1' WHERE id=?").run(m.id);
  const hit = (type: string, extra: object = {}, id?: string) => {
    const r = resendReq({ type, created_at: t0.toISOString(), data: { email_id: "re_1", ...extra } }, { id });
    return handleResend(r.raw, r.headers, env, t0);
  };
  expect(hit("email.delivered").status).toBe(200);
  expect(delivery(m.id)).toBe("delivered");
  const b = hit("email.bounced", { bounce: { type: "Permanent", subType: "General", message: "550 no such user" } }, "same-id");
  expect(b.body.matched).toBe(true);
  expect(isSuppressed(l.profile.email)).toBeTruthy();
  expect(hit("email.bounced", { bounce: { type: "Permanent" } }, "same-id").body.duplicate).toBe(true);
  expect(db().prepare("SELECT count(*) n FROM bounces").get()).toEqual({ n: 1 });
  hit("email.delivered"); // arrives late
  expect(delivery(m.id)).toBe("bounced");
  expect(hit("email.unknown_event").body.ignored).toBe("email.unknown_event");
  expect(applyDelivery({ providerId: "not-ours", state: "delivered" }).matched).toBe(false);
});
test("a transient Resend bounce is soft; a spam complaint suppresses the lead", async () => {
  const l = lead();
  const m = await sendTo(l);
  db().prepare("UPDATE messages SET provider_id='re_2' WHERE id=?").run(m.id);
  const r = resendReq({ type: "email.bounced", data: { email_id: "re_2", bounce: { type: "Transient", message: "mailbox full" } } });
  handleResend(r.raw, r.headers, env, t0);
  expect(db().prepare("SELECT kind FROM bounces").get()).toEqual({ kind: "soft" });
  expect(get(l.id).blocked).toBe(false);
  const c = resendReq({ type: "email.complained", data: { email_id: "re_2" } });
  handleResend(c.raw, c.headers, env, t0);
  expect(get(l.id).blocked).toBe(true);
  expect(isSuppressed(l.profile.email)).toBeTruthy();
});
test("a Resend inbound event is stored as a reply and a bare STOP suppresses", async () => {
  const l = lead();
  const out = await sendTo(l);
  const r = resendReq({
    type: "email.received",
    created_at: t0.toISOString(),
    data: {
      email_id: "in_1",
      message_id: "<in-1@client.test>",
      from: `Alex <${l.profile.email}>`,
      subject: "Re: Your website",
      text: "Interested!",
      headers: { "in-reply-to": `<studio.${out.id}@studio.example>` },
    },
  });
  expect(handleResend(r.raw, r.headers, env, t0).body.result).toBe("stored");
  expect(db().prepare("SELECT body,parent_id FROM messages WHERE kind='reply'").get()).toEqual({ body: "Interested!", parent_id: out.id });
  const l2 = lead();
  const s = resendReq({ type: "email.received", data: { email_id: "in_2", from: l2.profile.email, subject: "Re", text: "STOP" } });
  handleResend(s.raw, s.headers, env, t0);
  expect(get(l2.id).blocked).toBe(true);
});

const waBody = (value: object) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value }] }] });
const waReq = (body: string, secret = "wa-app-secret") => hdr({ "x-hub-signature-256": signMeta(secret, body) });
test("WhatsApp subscription handshake needs the verify token", () => {
  const q = (o: Record<string, string>) => new URLSearchParams(o);
  expect(verifyWhatsAppSubscription(q({ "hub.mode": "subscribe", "hub.verify_token": "wa-verify-token", "hub.challenge": "12345" }), env)).toMatchObject({
    status: 200,
    text: "12345",
  });
  expect(verifyWhatsAppSubscription(q({ "hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "1" }), env).status).toBe(403);
  expect(verifyWhatsAppSubscription(q({ "hub.mode": "subscribe", "hub.verify_token": "x", "hub.challenge": "1" }), {}).status).toBe(503);
});
test("WhatsApp statuses update delivery and inbound messages are stored, threaded by context id, once", async () => {
  const l = lead({ phone: "+447700900555" });
  const out = await sendTo(l, "whatsapp", "Hi from the studio");
  db().prepare("UPDATE messages SET provider_id='wamid.OUT' WHERE id=?").run(out.id);
  const ts = String(Math.floor(t0.getTime() / 1000));
  const statuses = waBody({
    statuses: [
      { id: "wamid.OUT", status: "delivered", timestamp: ts, recipient_id: "447700900555" },
      { id: "wamid.OUT", status: "read", timestamp: String(Number(ts) + 5) },
    ],
  });
  expect(handleWhatsApp(statuses, waReq(statuses), env, t0).body).toMatchObject({ ok: true, statuses: 2 });
  expect(delivery(out.id)).toBe("read");
  const inbound = waBody({
    messages: [{ from: "447700900555", id: "wamid.IN1", timestamp: String(Number(ts) + 60), type: "text", text: { body: "Yes please, send details" }, context: { id: "wamid.OUT" } }],
  });
  expect(handleWhatsApp(inbound, waReq(inbound), env, new Date(t0.getTime() + 120000)).body.messages).toBe(1);
  expect(handleWhatsApp(inbound, waReq(inbound), env, new Date(t0.getTime() + 120000)).body.messages).toBe(0); // provider retry
  const reply = db().prepare("SELECT body,parent_id,channel,status,classification FROM messages WHERE kind='reply'").get() as Record<string, string>;
  expect(reply).toMatchObject({ body: "Yes please, send details", parent_id: out.id, channel: "whatsapp", status: "replied", classification: "interested" });
  const failed = waBody({ statuses: [{ id: "wamid.OUT", status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] }] });
  handleWhatsApp(failed, waReq(failed), env, t0);
  expect(delivery(out.id)).toBe("failed");
});
test("a tampered WhatsApp body or a non-JSON body is rejected", () => {
  const body = waBody({ messages: [] });
  expect(handleWhatsApp(body + " ", waReq(body), env, t0).status).toBe(401);
  const junk = "not json";
  expect(handleWhatsApp(junk, waReq(junk), env, t0).status).toBe(400);
});

// ---------------------------------------------------------------- API surface and secrets

test("the inbox API lists replies and a thread, and sources never expose secret values", async () => {
  const l = lead();
  const out = await sendTo(l);
  const r = stored(
    ingestInbound(
      {
        channel: "email",
        source: "imap",
        from: l.profile.email,
        subject: "Re: Your website",
        text: "Can you call me?",
        externalId: "api1",
        inReplyTo: `<studio.${out.id}@studio.example>`,
      },
      new Date(t0.getTime() + 60000),
    ),
  );
  const list = inboxGet(new URLSearchParams({ tab: "needs", reply: r.id }));
  expect(list.counts.needs).toBe(1);
  expect(list.thread?.items.map((m) => m.direction)).toEqual(["out", "in"]);
  const saved = process.env.RESEND_WEBHOOK_SECRET;
  process.env.RESEND_WEBHOOK_SECRET = "super-secret-value-123";
  process.env.STUDIO_IMAP_PASS = "imap-secret-456";
  try {
    const s = JSON.stringify(sources());
    expect(s).not.toContain("super-secret-value-123");
    expect(s).not.toContain("imap-secret-456");
  } finally {
    if (saved === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
    else process.env.RESEND_WEBHOOK_SECRET = saved;
    delete process.env.STUDIO_IMAP_PASS;
  }
  const res = await inboxPost({ op: "mark-answered", replyId: r.id, outcome: "meeting" }, origin);
  expect(res.message).toMatch(/answered/);
  expect(get(l.id).stage).toBe("Meeting");
  await expect(inboxPost({ op: "nope" }, origin)).rejects.toThrow();
});
