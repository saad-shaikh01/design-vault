import { test, expect, beforeAll, afterAll, beforeEach, describe } from "vitest";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { saveBillingSettings } from "../lib/studio/billing/settings";
import { createInvoice, issueInvoice, markPaid, recordPayment, creditInvoice, voidInvoice } from "../lib/studio/billing/invoices";
import { savePortalSettings } from "../lib/studio/portal/settings";
import {
  addChecklistItem, addMessage, approvals, checklist, CapError, createProject, decideApproval, getProject, messages, milestones, progress,
  requestApproval, requestRevision, revisionUsage, revisions, saveMilestone, saveProject, setChecklistItem, setPackageCap, packageCap, setRevisionStatus,
} from "../lib/studio/portal/projects";
import { UPLOAD_EXTENSIONS } from "../lib/studio/portal/extensions";
import { ALLOWED_EXTENSIONS, checkUpload, disposition, safeFileName, UploadError } from "../lib/studio/portal/files";
import { LocalStorage, MemoryStorage, setFileStorage } from "../lib/studio/portal/storage";
import { addFile, files, fileOf } from "../lib/studio/portal/uploads";
import { createLink, extendLink, links, resolveLink, revokeLink, hashToken } from "../lib/studio/portal/links";
import { closeProject, deliver, deliveryGate, DeliveryBlocked, referralToLead, submitReferral, submitTestimonial, testimonial, withdrawDelivery } from "../lib/studio/portal/delivery";
import { portalGet, portalPost } from "../lib/studio/portal/public";
import { portalLimiter, Limiter } from "../lib/studio/portal/limit";
import { portalGet as ownerGet, portalPost as ownerPost } from "../lib/studio/portal/api";

const dir = "exports/studio-p15-test-" + randomUUID();
const t0 = new Date("2026-06-10T12:00:00Z");
const day = (n: number) => new Date(t0.getTime() + n * 86_400_000);
let n = 0;
const lead = (name = "Portal Client") => {
  const [id] = add([
    profile.parse({ name: `${name} ${++n}`, industry: "Dental", city: "Leeds", contact: "Alex", email: `c${n}@portal${n}.test`, phone: "+4478200001" + String(n).padStart(2, "0"), state: "Missing" }),
  ]);
  return id;
};
const mem = new MemoryStorage();
beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_PASSWORD = "p15-test-password-0123456789";
  setFileStorage(mem);
  saveBillingSettings({ currency: "USD", businessName: "Saad Studio", businessAddress: "1 High St", depositBps: 5000 });
});
beforeEach(() => portalLimiter.reset());
afterAll(() => {
  setFileStorage();
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\n");
const ZIP = new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9, 9]);
const origin = "http://studio.test";
const portalUrl = (t: string, tail = "") => `${origin}/portal/${t}${tail}`;
const form = (t: string, fields: Record<string, string | File>, ip = "9.9.9.9") => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return new Request(portalUrl(t), { method: "POST", body: f, headers: { origin, host: "studio.test", "x-forwarded-for": ip } });
};
const getReq = (t: string, tail = "", ip = "9.9.9.9") => new Request(portalUrl(t, tail), { headers: { host: "studio.test", "x-forwarded-for": ip } });
const parts = (tail: string) => tail.split("/").filter(Boolean);
const view = (t: string, tail = "", ip?: string) => portalGet(getReq(t, tail, ip), t, parts(tail));
const post = (t: string, fields: Record<string, string | File>, ip?: string) => portalPost(form(t, fields, ip), t, []);
const file = (name: string, bytes: Uint8Array, type = "application/octet-stream") => new File([Buffer.from(bytes)], name, { type });

/** a project with a portal link for a fresh client */
function setup(opts: { name?: string } = {}) {
  const leadId = lead(opts.name);
  const p = createProject({ leadId, name: `${opts.name ?? "Site"} ${n}` }, t0);
  const { token } = createLink(p.id, {}, new Date());
  return { leadId, p, token };
}
const issued = (leadId: string, amount = 100_000) =>
  issueInvoice(createInvoice({ leadId, label: "Website", lines: [{ kind: "custom", description: "Website", qty: 1, unit_minor: amount, interval: "" }] }).id, {}, new Date());

describe("migration", () => {
  test("version 80 applied and tables exist", () => {
    expect(schemaVersion(db())).toBe(latest);
    expect(latest).toBeGreaterThanOrEqual(80);
    for (const t of ["projects", "project_checklist", "project_milestones", "project_files", "project_revisions", "project_approvals", "project_messages", "portal_links", "project_events", "testimonials", "referrals"])
      expect(db().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(t)).toBeTruthy();
  });
  test("project events are append-only", () => {
    const { p } = setup();
    expect(() => db().prepare("DELETE FROM project_events WHERE project_id=?").run(p.id)).toThrow(/append-only/);
    expect(() => db().prepare("UPDATE project_events SET action='x' WHERE project_id=?").run(p.id)).toThrow(/append-only/);
  });
});

describe("projects, checklists and milestones", () => {
  test("a new project seeds the asset checklist, the handover checklist and milestones", () => {
    const { p } = setup();
    expect(p.status).toBe("brief");
    expect(checklist(p.id, "asset").map((i) => i.label)).toEqual(["Logo", "Photos", "Text and prices", "Domain access"]);
    expect(checklist(p.id, "handover").map((i) => i.label)).toContain("Credentials handed over");
    expect(milestones(p.id)).toHaveLength(4);
    expect(get(p.lead_id).events[0].text).toMatch(/Project started/);
  });
  test("revision cap comes from the package, then the default, then an explicit value", () => {
    savePortalSettings({ defaultRevisionCap: 3 });
    expect(createProject({ leadId: lead() }).revision_cap).toBe(3);
    setPackageCap("pkg-1", 1);
    expect(packageCap("pkg-1")).toBe(1);
    expect(createProject({ leadId: lead(), packageId: "pkg-1" }).revision_cap).toBe(1);
    expect(createProject({ leadId: lead(), packageId: "pkg-1", revisionCap: 5 }).revision_cap).toBe(5);
    setPackageCap("pkg-1", null);
    expect(packageCap("pkg-1")).toBeUndefined();
    savePortalSettings({});
  });
  test("preview url must be a web link; brief fields are bounded", () => {
    const { p } = setup();
    expect(() => saveProject(p.id, { preview_url: "javascript:alert(1)" })).toThrow();
    expect(saveProject(p.id, { preview_url: "https://preview.example.test/x", brief: { goals: "More bookings" } }).brief.goals).toBe("More bookings");
    expect(() => saveProject(p.id, { brief: { goals: "x".repeat(2000) } })).toThrow();
  });
  test("progress follows milestones", () => {
    const { p } = setup();
    expect(progress(p.id)).toBe(0);
    const ms = milestones(p.id);
    saveMilestone(p.id, ms[0].id, { done: true });
    saveMilestone(p.id, ms[1].id, { done: true });
    expect(progress(p.id)).toBe(50);
    saveMilestone(p.id, ms[1].id, { done: false });
    expect(progress(p.id)).toBe(25);
  });
  test("credentials are never stored: secret-looking notes are refused and only 'provided' is kept", () => {
    const { p } = setup();
    const item = checklist(p.id, "handover").find((i) => i.label === "Credentials handed over")!;
    for (const bad of ["password: hunter2", "the login is admin pwd=abc123", "api key: sk_live_123", "https://admin:secret@host.test"])
      expect(() => setChecklistItem(p.id, item.id, { note: bad })).toThrow(/looks like a password/);
    expect(() => addChecklistItem(p.id, { kind: "handover", label: "Extra", hint: "token: abcdef" })).toThrow();
    setChecklistItem(p.id, item.id, { status: "provided", note: "Handed over in person on 1 July" });
    const after = checklist(p.id, "handover").find((i) => i.id === item.id)!;
    expect(after.status).toBe("provided");
    expect(after.provided_at).toBeTruthy();
    expect(JSON.stringify(db().prepare("SELECT * FROM project_checklist WHERE id=?").get(item.id))).not.toMatch(/hunter2|sk_live/);
  });
  test("a client cannot edit handover items or labels", () => {
    const { p } = setup();
    const handover = checklist(p.id, "handover")[0];
    expect(() => setChecklistItem(p.id, handover.id, { status: "provided" }, "client")).toThrow(/not found/);
    const asset = checklist(p.id, "asset")[0];
    expect(() => setChecklistItem(p.id, asset.id, { label: "Hacked" }, "client")).toThrow();
    setChecklistItem(p.id, asset.id, { status: "provided" }, "client");
  });
});

describe("revisions and approvals", () => {
  test("client requests stop at the cap; owner entries and declined requests do not count", () => {
    const p = createProject({ leadId: lead(), revisionCap: 2 });
    requestRevision(p.id, { title: "Bigger logo" }, "client");
    requestRevision(p.id, { title: "Owner note" }, "owner");
    expect(revisionUsage(p.id)).toEqual({ used: 1, cap: 2, left: 1 });
    const third = requestRevision(p.id, { title: "New colours" }, "client");
    expect(() => requestRevision(p.id, { title: "Third" }, "client")).toThrow(CapError);
    expect(revisions(p.id)).toHaveLength(3);
    setRevisionStatus(p.id, third, "declined");
    expect(revisionUsage(p.id).left).toBe(1);
    requestRevision(p.id, { title: "Fits now" }, "client");
    expect(revisions(p.id).map((r) => r.seq)).toEqual([4, 3, 2, 1]);
  });
  test("cap of zero blocks client requests entirely", () => {
    const p = createProject({ leadId: lead(), revisionCap: 0 });
    expect(() => requestRevision(p.id, { title: "x" }, "client")).toThrow(/revision round/);
  });
  test("approval: approve needs a name; changes need a comment and use a revision round", () => {
    const p = createProject({ leadId: lead(), revisionCap: 1 });
    const a = requestApproval(p.id, { title: "Home page design" });
    expect(() => decideApproval(p.id, a, { approve: true, name: "" })).toThrow();
    expect(() => decideApproval(p.id, a, { approve: false, name: "Dr Jones" })).toThrow(/what should change/);
    decideApproval(p.id, a, { approve: false, name: "Dr Jones", comment: "Make the header calmer" });
    expect(approvals(p.id)[0].status).toBe("changes");
    expect(revisionUsage(p.id).used).toBe(1);
    expect(() => decideApproval(p.id, a, { approve: true, name: "Dr Jones" })).toThrow(/already/);
    const b = requestApproval(p.id, { title: "Final" });
    expect(() => decideApproval(p.id, b, { approve: false, name: "Dr Jones", comment: "again" })).toThrow(CapError);
    decideApproval(p.id, b, { approve: true, name: "Dr Jones" });
    expect(approvals(p.id).find((x) => x.id === b)!.status).toBe("approved");
  });
});

describe("upload validation", () => {
  test("filenames are sanitised: no paths, controls, leading dots or bidi tricks", () => {
    expect(safeFileName("../../etc/passwd.png")).toBe("passwd.png");
    expect(safeFileName("C:\\Users\\x\\logo final.PNG")).toBe("logo final.png");
    expect(safeFileName("..hidden.pdf")).toBe("hidden.pdf");
    expect(safeFileName("a\u0000b\n.png")).toBe("ab.png");
    expect(safeFileName("evil\u202Egnp.exe")).toBe("evilgnp.exe");
    expect(safeFileName("")).toBe("file");
    expect(safeFileName('x";y.png')).not.toMatch(/["';]/);
    expect(safeFileName("a".repeat(300) + ".png").length).toBeLessThanOrEqual(90);
  });
  test("only allowed types whose contents match; the browser-sent type is ignored", () => {
    expect(checkUpload("logo.png", PNG, 1e6).mime).toBe("image/png");
    expect(checkUpload("doc.pdf", PDF, 1e6).mime).toBe("application/pdf");
    expect(checkUpload("site.zip", ZIP, 1e6).mime).toBe("application/zip");
    expect(checkUpload("notes.txt", new TextEncoder().encode("Opening hours: 9-5 ✓"), 1e6).mime).toMatch(/^text\/plain/);
    const code = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return (e as UploadError).code;
      }
    };
    expect(code(() => checkUpload("run.exe", new Uint8Array([0x4d, 0x5a, 0, 0]), 1e6))).toBe("bad_type");
    expect(code(() => checkUpload("page.html", new TextEncoder().encode("<script>x</script>"), 1e6))).toBe("bad_type");
    expect(code(() => checkUpload("logo.svg", new TextEncoder().encode("<svg onload=x>"), 1e6))).toBe("bad_type");
    expect(code(() => checkUpload("fake.png", PDF, 1e6))).toBe("mismatch");
    expect(code(() => checkUpload("fake.txt", new Uint8Array([1, 0, 2]), 1e6))).toBe("mismatch");
    expect(code(() => checkUpload("empty.png", new Uint8Array(), 1e6))).toBe("empty");
    expect(code(() => checkUpload("big.png", PNG, 5))).toBe("too_large");
    expect(code(() => checkUpload("noext", PNG, 1e6))).toBe("bad_type");
    expect(code(() => checkUpload("double.png.exe", PNG, 1e6))).toBe("bad_type");
  });
  test("storage keys are server-generated and the local store rejects traversal", async () => {
    const c = checkUpload("../../x.png", PNG, 1e6);
    expect(c.key).toMatch(/^[a-f0-9]{32}$/);
    expect(c.name).toBe("x.png");
    const local = new LocalStorage(dir + "/files");
    for (const key of ["../escape", "..%2f..", "a/b", "short", "A".repeat(32), "/etc/passwd"]) await expect(local.put(key, PNG)).rejects.toThrow(/Invalid storage key/);
    await local.put(c.key, PNG);
    expect(Buffer.from((await local.get(c.key))!)).toEqual(Buffer.from(PNG));
    await expect(local.put(c.key, PNG)).rejects.toThrow(); // never overwrites
    await local.delete(c.key);
    expect(await local.get(c.key)).toBeUndefined();
  });
  test("the browser-safe extension list matches the server", () => {
    expect([...UPLOAD_EXTENSIONS].sort()).toEqual([...ALLOWED_EXTENSIONS].sort());
  });
  test("Content-Disposition is always an attachment with a header-safe name", () => {
    const d = disposition('x"\r\nSet-Cookie: a=b.png');
    expect(d.startsWith("attachment;")).toBe(true);
    expect(d).not.toMatch(/[\r\n]/);
  });
  test("size limits come from settings; the project upload space is capped", async () => {
    savePortalSettings({ maxUploadMb: 1, maxProjectMb: 10 });
    const { p } = setup();
    const big = new Uint8Array(1_048_576 + 1);
    big.set(PNG);
    await expect(addFile(p.id, "client", { name: "big.png", data: big }, "client")).rejects.toThrow(/1 MB limit/);
    const ok = new Uint8Array(1_000_000);
    ok.set(PNG);
    for (let i = 0; i < 10; i++) await addFile(p.id, "client", { name: `p${i}.png`, data: ok }, "client");
    await expect(addFile(p.id, "client", { name: "one-more.png", data: ok }, "client")).rejects.toThrow(/10 MB upload space/);
    savePortalSettings({});
  });
  test("an upload to a checklist item marks it provided; items of other projects are refused", async () => {
    const a = setup();
    const b = setup();
    const item = checklist(a.p.id, "asset")[0];
    await addFile(a.p.id, "client", { name: "logo.png", data: PNG, checklistId: item.id }, "client");
    expect(checklist(a.p.id, "asset")[0].status).toBe("provided");
    await expect(addFile(b.p.id, "client", { name: "logo.png", data: PNG, checklistId: item.id }, "client")).rejects.toThrow(/not found/);
    const handover = checklist(a.p.id, "handover")[0];
    await expect(addFile(a.p.id, "client", { name: "x.png", data: PNG, checklistId: handover.id }, "client")).rejects.toThrow(/not found/);
  });
  test("a refused upload leaves nothing in storage", async () => {
    const { p } = setup();
    const before = mem.files.size;
    await expect(addFile(p.id, "client", { name: "x.png", data: PNG, checklistId: "nope" }, "client")).rejects.toThrow();
    expect(mem.files.size).toBe(before);
  });
});

describe("portal links", () => {
  test("only the hash is stored; tokens are 48 hex characters", () => {
    const { p, token } = setup();
    expect(token).toMatch(/^[a-f0-9]{48}$/);
    const raw = JSON.stringify(db().prepare("SELECT * FROM portal_links WHERE project_id=?").all(p.id));
    expect(raw).not.toContain(token);
    expect(raw).toContain(hashToken(token));
    expect(resolveLink(token).state).toBe("ok");
  });
  test("malformed, unknown and revoked tokens are all 'invalid'", () => {
    const { p, token } = setup();
    expect(resolveLink("x").state).toBe("invalid");
    expect(resolveLink("0".repeat(48)).state).toBe("invalid");
    expect(resolveLink(token.toUpperCase()).state).toBe("invalid");
    revokeLink(p.id, links(p.id)[0].id);
    expect(resolveLink(token).state).toBe("invalid");
  });
  test("expiry uses the link lifetime and can be extended; revoked links cannot be extended", () => {
    const p = createProject({ leadId: lead() });
    const { token, id } = createLink(p.id, { days: 2 }, t0);
    expect(resolveLink(token, day(1)).state).toBe("ok");
    expect(resolveLink(token, day(2)).state).toBe("expired");
    extendLink(p.id, id, 10, day(2));
    expect(resolveLink(token, day(5)).state).toBe("ok");
    revokeLink(p.id, id);
    expect(() => extendLink(p.id, id, 5)).toThrow();
  });
  test("a link only revokes through its own project", () => {
    const a = setup();
    const b = setup();
    revokeLink(b.p.id, links(a.p.id)[0].id);
    expect(resolveLink(a.token).state).toBe("ok");
  });
});

describe("delivery gate and payment", () => {
  test("no invoice, an unpaid invoice and a part payment all block; paid in full opens", async () => {
    const { p, leadId } = setup();
    await addFile(p.id, "studio", { name: "site.zip", data: ZIP }, "owner");
    expect(deliveryGate(p.id).ok).toBe(false);
    expect(() => deliver(p.id)).toThrow(DeliveryBlocked);
    const inv = issued(leadId, 100_000);
    expect(deliveryGate(p.id).reason).toMatch(/not paid in full/);
    recordPayment(inv.id, { amount_minor: 50_000, method: "bank", paid_on: "2026-06-10" });
    expect(() => deliver(p.id)).toThrow(/blocked/);
    expect(getProject(p.id).status).toBe("brief");
    markPaid(inv.id);
    expect(deliveryGate(p.id).ok).toBe(true);
    const done = deliver(p.id);
    expect(done.status).toBe("delivered");
    expect(done.delivered_at).toBeTruthy();
    expect(get(leadId).stage).toBe("Delivered");
    expect(files(p.id, "studio")[0].released_at).toBeTruthy();
    expect(testimonial(p.id)?.status).toBe("requested");
  });
  test("a fully credited invoice opens the gate; a voided one is ignored; a maintenance invoice never blocks", async () => {
    const { p, leadId } = setup();
    await addFile(p.id, "studio", { name: "site.zip", data: ZIP }, "owner");
    const a = issued(leadId, 10_000);
    creditInvoice(a.id, 10_000, "goodwill");
    expect(deliveryGate(p.id).ok).toBe(true);
    const b = issued(leadId, 5_000);
    expect(deliveryGate(p.id).ok).toBe(false);
    voidInvoice(b.id, "mistake");
    expect(deliveryGate(p.id).ok).toBe(true);
    const m = createInvoice({ leadId, label: "Care plan", lines: [{ kind: "custom", description: "Care", qty: 1, unit_minor: 4900, interval: "" }] });
    db().prepare("UPDATE invoices SET kind='maintenance' WHERE id=?").run(m.id);
    issueInvoice(m.id);
    expect(deliveryGate(p.id).ok).toBe(true);
  });
  test("delivery needs at least one final file", () => {
    const { p, leadId } = setup();
    markPaid(issued(leadId).id);
    expect(() => deliver(p.id)).toThrow(/at least one final file/);
  });
  test("another client's paid invoice never opens this project's gate", async () => {
    const a = setup();
    const b = setup();
    markPaid(issued(b.leadId).id);
    await addFile(a.p.id, "studio", { name: "site.zip", data: ZIP }, "owner");
    expect(deliveryGate(a.p.id).ok).toBe(false);
  });
  test("withdrawing delivery hides the files again; close revokes every link", async () => {
    const { p, leadId, token } = setup();
    await addFile(p.id, "studio", { name: "site.zip", data: ZIP }, "owner");
    markPaid(issued(leadId).id);
    deliver(p.id);
    withdrawDelivery(p.id);
    expect(files(p.id, "studio")[0].released_at).toBeNull();
    expect(getProject(p.id).status).toBe("review");
    deliver(p.id);
    closeProject(p.id);
    expect(resolveLink(token).state).toBe("invalid");
  });
  test("final files added after delivery are released at once", async () => {
    const { p, leadId } = setup();
    await addFile(p.id, "studio", { name: "a.zip", data: ZIP }, "owner");
    markPaid(issued(leadId).id);
    deliver(p.id);
    const id = await addFile(p.id, "studio", { name: "b.zip", data: ZIP }, "owner");
    expect(fileOf(p.id, id)!.released_at).toBeTruthy();
  });
});

describe("public portal: access control", () => {
  test("a valid link opens its own page, noindex, no-store, with a restrictive policy", async () => {
    const { p, token } = setup();
    const r = await view(token);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-robots-tag")).toMatch(/noindex/);
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    expect(r.headers.get("content-security-policy")).toMatch(/script-src 'none'/);
    const html = await r.text();
    expect(html).toContain(p.name);
    expect(html).toContain('name="robots" content="noindex');
    expect(html).not.toMatch(/<script/i);
  });
  test("unknown, malformed, revoked and expired links never reveal anything", async () => {
    const { p, token } = setup();
    expect((await view("0".repeat(48))).status).toBe(404);
    expect((await view("short")).status).toBe(404);
    revokeLink(p.id, links(p.id)[0].id);
    const gone = await view(token);
    expect(gone.status).toBe(404);
    expect(await gone.text()).not.toContain(p.name);
    const q = createProject({ leadId: lead() });
    const { token: t2 } = createLink(q.id, { days: 1 }, new Date(Date.now() - 3 * 86_400_000));
    const old = await view(t2);
    expect(old.status).toBe(410);
    expect(await old.text()).not.toContain(q.name);
  });
  test("one token cannot read another client's files, invoices or messages", async () => {
    const A = setup({ name: "Alpha Dental" });
    const B = setup({ name: "Bravo Bakery" });
    await addFile(B.p.id, "client", { name: "bravo-secret-logo.png", data: PNG }, "client");
    await addFile(B.p.id, "studio", { name: "bravo-final.zip", data: ZIP }, "owner");
    const bClient = files(B.p.id, "client")[0];
    const bFinal = files(B.p.id, "studio")[0];
    addMessage(B.p.id, "client", "Bravo private message");
    const invB = issued(B.leadId, 77_700);
    markPaid(invB.id);
    deliver(B.p.id);
    const pageA = await (await view(A.token)).text();
    for (const leak of ["bravo-secret-logo", "bravo-final", "Bravo private message", "Bravo Bakery", invB.number ?? "INV-", "777.00"]) expect(pageA).not.toContain(leak);
    for (const f of [bClient, bFinal]) expect((await view(A.token, `/file/${f.id}`)).status).toBe(404);
    expect((await view(B.token, `/file/${bClient.id}`)).status).toBe(200);
    expect((await view(B.token, `/file/${bFinal.id}`)).status).toBe(200);
    const res = await post(A.token, { intent: "approve", approval: "0".repeat(24), name: "Mallory" });
    expect(res.status).toBe(400);
    expect(approvals(B.p.id)).toHaveLength(0);
    expect(messages(B.p.id)).toHaveLength(1);
    // B's page does show B's own invoice
    const pageB = await (await view(B.token)).text();
    expect(pageB).toContain(invB.number!);
  });
  test("a token for project A cannot write into project B through crafted form fields", async () => {
    const A = setup();
    const B = setup();
    const itemB = checklist(B.p.id, "asset")[0];
    const r = await post(A.token, { intent: "upload", checklist: itemB.id, file: file("logo.png", PNG) });
    expect(r.status).toBe(400);
    expect(files(B.p.id)).toHaveLength(0);
    expect(files(A.p.id)).toHaveLength(0);
    const r2 = await post(A.token, { intent: "provided", checklist: itemB.id });
    expect(r2.status).toBe(400);
    expect(checklist(B.p.id, "asset")[0].status).toBe("pending");
    const r3 = await post(A.token, { intent: "message", body: "hi", projectId: B.p.id });
    expect(r3.status).toBe(303);
    expect(messages(B.p.id)).toHaveLength(0);
    expect(messages(A.p.id)).toHaveLength(1);
  });
  test("revoking takes effect at once for pages, downloads and posts", async () => {
    const { p, token } = setup();
    await addFile(p.id, "client", { name: "logo.png", data: PNG }, "client");
    const id = files(p.id)[0].id;
    expect((await view(token, `/file/${id}`)).status).toBe(200);
    revokeLink(p.id, links(p.id)[0].id);
    expect((await view(token, `/file/${id}`)).status).toBe(404);
    expect((await view(token)).status).toBe(404);
    expect((await post(token, { intent: "message", body: "hello" })).status).toBe(404);
    expect(messages(p.id)).toHaveLength(0);
  });
  test("final files are not downloadable before delivery or after it is withdrawn", async () => {
    const { p, leadId, token } = setup();
    const fid = await addFile(p.id, "studio", { name: "final.zip", data: ZIP }, "owner");
    expect((await view(token, `/file/${fid}`)).status).toBe(404);
    markPaid(issued(leadId).id);
    deliver(p.id);
    expect((await view(token, `/file/${fid}`)).status).toBe(200);
    withdrawDelivery(p.id);
    expect((await view(token, `/file/${fid}`)).status).toBe(404);
  });
  test("an unpaid project shows no final file names, only a payment note", async () => {
    const { p, leadId, token } = setup();
    await addFile(p.id, "studio", { name: "hidden-final.zip", data: ZIP }, "owner");
    issued(leadId);
    const html = await (await view(token)).text();
    expect(html).not.toContain("hidden-final");
    expect(html).toMatch(/Delivery follows payment/);
  });
  test("downloads are attachments with the stored type, nosniff and a sandbox policy", async () => {
    const { p, token } = setup();
    await addFile(p.id, "client", { name: 'logo "x".png', data: PNG }, "client");
    const f = files(p.id)[0];
    const r = await view(token, `/file/${f.id}`);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toMatch(/sandbox/);
    expect(r.headers.get("x-robots-tag")).toMatch(/noindex/);
    expect(Buffer.from(await r.arrayBuffer())).toEqual(Buffer.from(PNG));
    expect((await view(token, "/file/not-an-id")).status).toBe(404);
    expect((await view(token, "/file/../x")).status).toBe(404);
  });
});

describe("public portal: actions", () => {
  test("upload through the form, with limits and type checks explained", async () => {
    savePortalSettings({ maxUploadMb: 1 });
    const { p, token } = setup();
    const item = checklist(p.id, "asset")[0];
    const ok = await post(token, { intent: "upload", checklist: item.id, file: file("logo.png", PNG, "text/html") });
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toMatch(/^\/portal\/[a-f0-9]{48}\?sent=upload/);
    expect(files(p.id)[0].mime).toBe("image/png");
    const exe = await post(token, { intent: "upload", file: file("setup.exe", new Uint8Array([0x4d, 0x5a, 0, 0])) });
    expect(exe.status).toBe(400);
    expect(await exe.text()).toMatch(/not accepted/);
    const big = new Uint8Array(1_100_000);
    big.set(PNG);
    const tooBig = await post(token, { intent: "upload", file: file("big.png", big) });
    expect([400, 413]).toContain(tooBig.status);
    expect(files(p.id)).toHaveLength(1);
    expect((await post(token, { intent: "upload" })).status).toBe(400);
    savePortalSettings({});
  });
  test("an oversized request body is cut off", async () => {
    savePortalSettings({ maxUploadMb: 1 });
    const { token } = setup();
    const req = new Request(portalUrl(token), { method: "POST", body: "x".repeat(1_300_000), headers: { origin, host: "studio.test", "content-type": "multipart/form-data; boundary=zzz" } });
    const r = await portalPost(req, token, []);
    expect([400, 413]).toContain(r.status);
    savePortalSettings({});
  });
  test("cross-site and origin-less posts are refused", async () => {
    const { p, token } = setup();
    const f = new FormData();
    f.set("intent", "message");
    f.set("body", "csrf");
    const evil = new Request(portalUrl(token), { method: "POST", body: f, headers: { origin: "http://evil.test", host: "studio.test" } });
    expect((await portalPost(evil, token, [])).status).toBe(400);
    const none = new Request(portalUrl(token), { method: "POST", body: f, headers: { host: "studio.test" } });
    expect((await portalPost(none, token, [])).status).toBe(400);
    expect(messages(p.id)).toHaveLength(0);
  });
  test("brief, revision cap, approval, message", async () => {
    const p = createProject({ leadId: lead(), revisionCap: 1 });
    const { token } = createLink(p.id);
    expect((await post(token, { intent: "brief", goals: "More bookings", pages: "Home, Prices" })).status).toBe(303);
    expect(getProject(p.id).brief.goals).toBe("More bookings");
    expect((await post(token, { intent: "revision", title: "Logo bigger" })).status).toBe(303);
    const capped = await post(token, { intent: "revision", title: "Again" });
    expect(capped.status).toBe(400);
    expect(await capped.text()).toMatch(/revision round/);
    const a = requestApproval(p.id, { title: "Design" });
    expect((await post(token, { intent: "approve", approval: a, name: "Dr Jones" })).status).toBe(303);
    expect(approvals(p.id)[0].status).toBe("approved");
    expect((await post(token, { intent: "message", body: "<b>hi</b>" })).status).toBe(303);
    const html = await (await view(token)).text();
    expect(html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(html).not.toContain("<b>hi</b>");
    expect((await post(token, { intent: "message", body: "   " })).status).toBe(400);
  });
  test("text from the studio and the client is always escaped", async () => {
    const p = createProject({ leadId: lead(), name: '<img src=x onerror=alert(1)> "Site"' });
    saveProject(p.id, { preview_url: "https://ok.test/?a=1&b=2" });
    const { token } = createLink(p.id);
    const html = await (await view(token)).text();
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });
  test("testimonial and referral only after delivery; a referral becomes a lead with source Referral", async () => {
    const { p, leadId, token } = setup();
    expect((await post(token, { intent: "testimonial", text: "Brilliant work indeed", author: "Dr Jones" })).status).toBe(404);
    await addFile(p.id, "studio", { name: "site.zip", data: ZIP }, "owner");
    markPaid(issued(leadId).id);
    deliver(p.id);
    expect((await post(token, { intent: "testimonial", text: "short", author: "Dr Jones" })).status).toBe(400);
    expect((await post(token, { intent: "testimonial", text: "Brilliant work indeed", author: "Dr Jones", publish: "yes" })).status).toBe(303);
    expect(testimonial(p.id)).toMatchObject({ status: "received", author: "Dr Jones", may_publish: 1 });
    expect(() => submitTestimonial(p.id, { text: "Second one here ok", author: "Dr Jones", mayPublish: false })).toThrow(/already/);
    expect((await post(token, { intent: "referral", name: "Mrs Baker", business: "Baker Bakes", contact: "baker@bakes.test", note: "Wants a shop site" })).status).toBe(303);
    const ref = db().prepare("SELECT id FROM referrals WHERE project_id=?").get(p.id) as { id: string };
    const l = get(referralToLead(ref.id));
    expect(l.profile.source).toBe("Referral");
    expect(l.profile.email).toBe("baker@bakes.test");
    expect(l.profile.about).toMatch(/Referred by/);
    expect(() => referralToLead(ref.id)).toThrow(/Already/);
  });
  test("referrals per project are limited", () => {
    const { p } = setup();
    for (let i = 0; i < 10; i++) submitReferral(p.id, { name: "Friend " + i, contact: `f${i}@x.test` });
    expect(() => submitReferral(p.id, { name: "One more", contact: "m@x.test" })).toThrow(/a lot of referrals/);
  });
});

describe("rate limits", () => {
  test("sliding window limiter", () => {
    let t = 0;
    const l = new Limiter(() => t);
    expect(l.take("k", 2, 1000)).toBe(0);
    expect(l.take("k", 2, 1000)).toBe(0);
    expect(l.take("k", 2, 1000)).toBeGreaterThan(0);
    t = 1001;
    expect(l.take("k", 2, 1000)).toBe(0);
  });
  test("guessing tokens from one address is throttled with Retry-After; another address is unaffected", async () => {
    const { token } = setup();
    let last: Response | undefined;
    for (let i = 0; i < 20; i++) last = await view(randomUUID().replaceAll("-", "").padEnd(48, "a"), "", "6.6.6.6");
    expect(last!.status).toBe(429);
    expect(last!.headers.get("retry-after")).toBeTruthy();
    expect((await view(token, "", "7.7.7.7")).status).toBe(200);
  });
  test("posts are limited per address", async () => {
    const { token } = setup();
    let status = 0;
    for (let i = 0; i < 45; i++) status = (await post(token, { intent: "message", body: "m" + i }, "5.5.5.5")).status;
    expect(status).toBe(429);
  });
});

describe("owner API", () => {
  test("list, detail and link creation; the token is shown once and never listed", async () => {
    const leadId = lead("Owner API");
    const l = get(leadId);
    l.stage = "Won";
    save(l);
    const list = ownerGet(new URLSearchParams()) as { ready: { id: string }[] };
    expect(list.ready.some((r) => r.id === leadId)).toBe(true);
    const r = (await ownerPost({ op: "project-create", leadId })) as { id: string };
    const after = ownerGet(new URLSearchParams()) as { ready: { id: string }[] };
    expect(after.ready.some((x) => x.id === leadId)).toBe(false);
    const detail = ownerGet(new URLSearchParams({ project: r.id })) as Record<string, unknown>;
    expect(Object.keys(detail)).toEqual(expect.arrayContaining(["project", "checklist", "milestones", "gate", "links", "events"]));
    expect(JSON.stringify(detail)).not.toMatch(/token_hash|storage_key/);
    expect(() => ownerGet(new URLSearchParams({ project: "../x" }))).toThrow();
    const link = (await ownerPost({ op: "link-create", projectId: r.id, label: "Dr Jones" }, origin)) as { link: string };
    expect(link.link).toMatch(/^http:\/\/studio\.test\/portal\/[a-f0-9]{48}$/);
    const listed = ownerGet(new URLSearchParams({ project: r.id }));
    expect(JSON.stringify(listed)).not.toContain(link.link.split("/").pop()!);
    await expect(ownerPost({ op: "nonsense" })).rejects.toThrow(/Unknown action/);
  });
  test("revoke through the API stops the link", async () => {
    const { p, token } = setup();
    await ownerPost({ op: "link-revoke", projectId: p.id, id: links(p.id)[0].id });
    expect((await view(token)).status).toBe(404);
  });
});
