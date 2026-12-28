import { test, expect, beforeAll, afterAll, describe } from "vitest";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { generate } from "../lib/studio/generate";
import { outreachOp } from "../lib/studio/api/outreach";
import { GET as pitchGet } from "../app/p/[token]/[[...part]]/route";
import { saveBillingSettings } from "../lib/studio/billing/settings";
import { createInvoice, issueInvoice, markPaid } from "../lib/studio/billing/invoices";
import { createProject } from "../lib/studio/portal/projects";
import { MemoryStorage, setFileStorage } from "../lib/studio/portal/storage";
import { addFile } from "../lib/studio/portal/uploads";
import { deliver, deliveryGate, DeliveryBlocked } from "../lib/studio/portal/delivery";
import { mergeLeads } from "../lib/studio/crm/merge";
import { eraseLead, previewErase } from "../lib/studio/compliance/erase";
import { addCandidates, approveCandidates } from "../lib/studio/sourcing/candidates";
import { addSuppression, suppressedBy } from "../lib/studio/messaging/suppression";
import { suppressLead } from "../lib/studio/messaging/optout";
import { screenProfile } from "../lib/studio/compliance/tombstone";
import { createDraft, approve } from "../lib/studio/messaging/messages";
import { dispatch } from "../lib/studio/messaging/dispatch";
import { saveSettings } from "../lib/studio/messaging/settings";
import { resetMockOutbox } from "../lib/studio/messaging/adapter";
import { saveComplianceSettings } from "../lib/studio/compliance/settings";

/**
 * Cross-phase seams recorded when the phase branches were integrated. Each test names the phases it joins.
 * Nothing is sent: adapters stay on the in-memory mock.
 */
const dir = "exports/studio-integration-test-" + randomUUID();
const origin = "http://studio.test";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36";
let n = 0;
beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_PASSWORD = "integration-test-password-0123";
  process.env.STUDIO_MOCK_OUTBOX = "memory";
  setFileStorage(new MemoryStorage());
  saveBillingSettings({ currency: "USD", businessName: "Integration Studio", businessAddress: "1 High St", depositBps: 5000 });
});
afterAll(() => {
  setFileStorage(undefined);
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const mk = (extra: Record<string, unknown> = {}) => {
  n++;
  return add([profile.parse({ name: "Integration Business " + n, industry: "Dental", city: "Leeds", contact: "Alex", email: `o${n}@integ${n}.test`, phone: "+4478500000" + String(n).padStart(2, "0"), services: "Check-ups", state: "Missing", ...extra })])[0];
};
async function pitched(tracking = true) {
  const id = mk();
  const l = get(id);
  await generate(l);
  await outreachOp("publish", l, { scope: "Four page site", price: 450, timeline: "2 weeks", booking: "", payment: "", invoice: "", delivery: "", days: 14, tracking });
  save(l);
  return get(id) as Lead & { share: NonNullable<Lead["share"]> };
}
const ctx = (token: string) => ({ params: Promise.resolve({ token, part: undefined }) });
const visit = (token: string, ip: string, ua = UA) => pitchGet(new Request(`${origin}/p/${token}`, { headers: { "user-agent": ua, "x-forwarded-for": ip } }), ctx(token));
const alertsFor = (leadId: string) => (db().prepare("SELECT COUNT(*) n FROM notifications WHERE lead_id=? AND type='pitch_opened'").get(leadId) as { n: number }).n;
const opens = (leadId: string) => (db().prepare("SELECT COUNT(*) n FROM pitch_events WHERE lead_id=? AND kind='open'").get(leadId) as { n: number }).n;

describe("P11 pitch tracking -> P12 owner alert", () => {
  test("a counted open raises one alert; a repeat by the same visitor, a bot and an untracked pitch raise none", async () => {
    const l = await pitched(true);
    expect((await visit(l.share.token, "203.0.113.20")).status).toBe(200);
    expect(opens(l.id)).toBe(1);
    expect(alertsFor(l.id)).toBe(1);
    await visit(l.share.token, "203.0.113.20"); // same visitor inside the dedupe window: not counted, not announced
    expect(opens(l.id)).toBe(1);
    expect(alertsFor(l.id)).toBe(1);
    await visit(l.share.token, "203.0.113.21", "WhatsApp/2.23 A"); // link-preview bot
    await visit(l.share.token, "203.0.113.22", "facebookexternalhit/1.1");
    expect(opens(l.id)).toBe(1);
    expect(alertsFor(l.id)).toBe(1);
    const quiet = await pitched(false);
    await visit(quiet.share.token, "203.0.113.30");
    expect(alertsFor(quiet.id)).toBe(0);
  });
});

describe("P14 invoices -> P15 delivery gate, also after a P16 merge", () => {
  test("files stay held until every issued invoice is paid, and a merge does not hide or free the invoices", async () => {
    const keep = mk();
    const gone = mk();
    const p = createProject({ leadId: gone, name: "Merged site" });
    await addFile(p.id, "studio", { name: "site.zip", data: new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0]) }, "owner");
    expect(deliveryGate(p.id).ok).toBe(false); // no invoice yet
    const inv = issueInvoice(createInvoice({ leadId: gone, label: "Website", lines: [{ kind: "custom", description: "Website", qty: 1, unit_minor: 100_000, interval: "" }] }).id, {}, new Date());
    expect(deliveryGate(p.id).reason).toMatch(/not paid in full/);
    mergeLeads(keep, gone, { confirm: true });
    // project moved to the kept lead; the issued invoice is a frozen record and stays under the old id
    expect(db().prepare("SELECT lead_id FROM projects WHERE id=?").get(p.id)).toMatchObject({ lead_id: keep });
    expect(db().prepare("SELECT lead_id FROM invoices WHERE id=?").get(inv.id)).toMatchObject({ lead_id: gone });
    const gate = deliveryGate(p.id);
    expect(gate.ok).toBe(false);
    expect(gate.reason).toMatch(/not paid in full/); // still sees the unpaid invoice (not "no invoice")
    expect(() => deliver(p.id)).toThrow(DeliveryBlocked);
    markPaid(inv.id);
    expect(deliveryGate(p.id).ok).toBe(true);
    expect(deliver(p.id).status).toBe("delivered");
  });
});

describe("P17 erasure and P16 suppression -> P10 sourcing", () => {
  test("an erased person is not suggested again and their queued suggestion is removed with them", () => {
    const email = "erase.me@sourcing-test.example";
    const queued = addCandidates([profile.parse({ name: "Queued Before Erasure", industry: "Dental", city: "Leeds", email, state: "Missing" })], { source: "Google Maps" });
    expect(queued.added).toBe(1); // a suggestion, not yet a lead
    const id = mk({ email, phone: "+447850011111", name: "Erasable Lead" });
    eraseLead(id, previewErase(id).token);
    expect((db().prepare("SELECT COUNT(*) n FROM sourcing_candidates WHERE lower(profile) LIKE '%erase.me@%'").get() as { n: number }).n).toBe(0);
    const again = addCandidates([profile.parse({ name: "Same Person", industry: "Dental", city: "Leeds", email: "Erase.Me@sourcing-test.example", state: "Missing" })], { source: "Google Maps" });
    expect(again.added).toBe(0);
    expect(again.skipped[0].reason).toMatch(/erased/);
    expect(screenProfile(profile.parse({ name: "x", email, state: "Missing" })).ok).toBe(false);
  });
  test("a suggestion that was queued before the address was suppressed is rejected on approval, not added", () => {
    const email = "dnc.later@sourcing-test.example";
    const q = addCandidates([profile.parse({ name: "Queued Then Suppressed", industry: "Dental", city: "Leeds", email, state: "Missing" })], { source: "Google Maps" });
    expect(q.added).toBe(1);
    addSuppression("email", email, "owner request");
    const ids = (db().prepare("SELECT id FROM sourcing_candidates WHERE lower(profile) LIKE ?").all("%" + email + "%") as { id: string }[]).map((r) => r.id);
    const res = approveCandidates(ids);
    expect(res.added).toEqual([]);
    expect(res.skipped[0].reason).toMatch(/do-not-contact/);
  });
  test("suppression survives a merge: the kept lead is suppressed when either lead was", () => {
    const keep = mk();
    const gone = mk();
    const l = get(gone);
    suppressLead(l, "asked to stop");
    mergeLeads(keep, gone, { confirm: true });
    expect(suppressedBy(get(keep))).toBeTruthy();
    expect(get(keep).blocked).toBe(true);
  });
});

describe("P4-P6 dispatch guards and P17 quiet hours keep their documented order", () => {
  test("the guards appear in dispatch() in the documented order", () => {
    const src = readFileSync(join(process.cwd(), "lib/studio/messaging/dispatch.ts"), "utf8");
    const body = src.slice(src.indexOf("export async function dispatch("));
    const order = ["suppressed", "blocked", "link_expired", "capped", "domain_capped", "outside_window", "quiet_hours", "settings_incomplete", "invalid_recipient", "not_due", "too_soon"];
    let at = -1;
    for (const code of order) {
      const i = body.indexOf(`"${code}"`, at + 1);
      expect(i, `${code} missing or out of order`).toBeGreaterThan(at);
      at = i;
    }
    // the sequence worker waits (never fails) on every retryable guard, including quiet hours
    const worker = readFileSync(join(process.cwd(), "lib/studio/sequences/worker.ts"), "utf8");
    for (const code of ["capped", "outside_window", "quiet_hours", "settings_incomplete", "too_soon", "domain_capped"]) expect(worker).toContain(`"${code}"`);
  });
  test("suppressed beats the send window, which beats quiet hours, which beat incomplete settings", async () => {
    resetMockOutbox();
    const night = new Date("2026-06-10T22:00:00Z");
    const base = { sender: "Saad", postalAddress: "1 High St, Leeds", emailCap: 100, whatsappCap: 100, windowStart: 9, windowEnd: 10, timezone: "UTC", whatsappMode: "mock" } as never;
    saveSettings(base);
    saveComplianceSettings({ rules: [{ id: "uk", label: "UK", dial: "44", timezone: "UTC", quietStart: 20, quietEnd: 8, footer: "", note: "" }] });
    const l = await pitched(false);
    const m = createDraft({ leadId: l.id, channel: "email", kind: "manual", subject: "Hello", body: "Hello there" }, { origin, now: night });
    approve([m.id], { origin, now: night });
    const code = async () => ((await dispatch(m.id, { origin, now: night, manual: true })) as { code?: string }).code;
    // outside the 09-10 window AND inside quiet hours: the window answers first
    expect(await code()).toBe("outside_window");
    saveSettings({ ...(base as object), windowStart: 0, windowEnd: 24 } as never);
    expect(await code()).toBe("quiet_hours");
    saveComplianceSettings({});
    saveSettings({ ...(base as object), windowStart: 0, windowEnd: 24, sender: "" } as never);
    expect(await code()).toBe("settings_incomplete");
    // suppression wins over everything above
    saveComplianceSettings({ rules: [{ id: "uk", label: "UK", dial: "44", timezone: "UTC", quietStart: 20, quietEnd: 8, footer: "", note: "" }] });
    saveSettings(base);
    suppressLead(get(l.id), "asked to stop");
    // suppressing the lead also cancels its queued message, so nothing reaches an adapter either way
    expect(["suppressed", "blocked", "not_sendable"]).toContain(await code());
    expect((db().prepare("SELECT status FROM messages WHERE id=?").get(m.id) as { status: string }).status).toBe("cancelled");
    saveComplianceSettings({});
  });
});
