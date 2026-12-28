import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { defaultWeights, dupKeys, duplicate, profile, score, scoreItems, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { maxImportRows, parseCsv } from "../lib/studio/sourcing/csv";
import { errorReportCsv, mapRows, suggestMapping } from "../lib/studio/sourcing/mapping";
import { addCandidates, approveCandidates, listCandidates, setCandidateStatus } from "../lib/studio/sourcing/candidates";
import { allowAll, parseRobots, robotsFor } from "../lib/studio/sourcing/robots";
import { checkUrl, type Fetched, type Fetcher } from "../lib/studio/sourcing/safe-fetch";
import { extractFacts } from "../lib/studio/sourcing/extract";
import { diagnose, pitchLine } from "../lib/studio/sourcing/diagnose";
import { HostLimiter, applyEnrichment, enrichSite } from "../lib/studio/sourcing/enrich";
import { explain, resetWeights, saveWeights } from "../lib/studio/sourcing/scoring";
import { fetchSheet, sheetCsvUrl } from "../lib/studio/sourcing/sheets";
import { listSearches, runDue, runSearch, saveSearch, saveSourcingSettings, setSearchProvider, type SearchProvider } from "../lib/studio/sourcing/searches";
import { dismissGroup, findDuplicateGroups, mergeLeads } from "../lib/studio/sourcing/merge";
import { setSourcingFetcher, sourcingGet, sourcingPost } from "../lib/studio/sourcing/api";
import { renderForLead } from "../lib/studio/messaging/vars";
import { reserve } from "../lib/studio/usage";

const dir = "exports/studio-p10-test-" + randomUUID();
const fx = (n: string) => readFileSync(`tests/fixtures/sourcing/${n}`, "utf8");
const t0 = new Date("2026-06-10T12:00:00Z");
const days = (n: number) => new Date(t0.getTime() + n * 86400000);
let n = 0;
const mk = (over: Record<string, unknown> = {}) =>
  profile.parse({ name: "Biz " + ++n, industry: "Dental", city: "Leeds", phone: "+4478200" + String(10000 + n), state: "Missing", ...over });
const lead = (over: Record<string, unknown> = {}) => get(add([mk(over)], false)[0]);

type Page = string | { status?: number; body?: string; ms?: number; type?: string };
/** Recorded-HTML transport: nothing touches the network. */
function site(pages: Record<string, Page>, log: { url: string; at: number }[] = [], clock = () => 0): Fetcher {
  return async (url) => {
    log.push({ url, at: clock() });
    const hit = pages[url];
    const r = typeof hit === "string" ? { body: hit } : (hit ?? { status: 404, body: "not found" });
    return {
      status: r.status ?? 200,
      url,
      headers: { "content-type": ("type" in r && r.type) || "text/html" },
      body: r.body ?? "",
      bytes: (r.body ?? "").length,
      ms: ("ms" in r && r.ms) || 120,
    } satisfies Fetched;
  };
}
const free = new HostLimiter(0);

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
});
afterAll(() => {
  setSearchProvider();
  setSourcingFetcher();
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  db().exec(
    "DELETE FROM sourcing_candidates; DELETE FROM saved_searches; DELETE FROM search_runs; DELETE FROM robots_cache; DELETE FROM duplicates_dismissed; DELETE FROM leads; DELETE FROM leads_index; DELETE FROM leads_fts; DELETE FROM usage_month; DELETE FROM messages; DELETE FROM tasks; DELETE FROM activity;",
  );
  resetWeights();
  saveSourcingSettings({ scheduled: true, reserve: 100 });
  setSearchProvider();
  setSourcingFetcher();
});

test("migration 20 creates the sourcing tables and is applied", () => {
  expect(schemaVersion(db())).toBe(latest);
  expect(latest).toBeGreaterThanOrEqual(20);
  for (const t of ["sourcing_candidates", "saved_searches", "search_runs", "robots_cache", "duplicates_dismissed"])
    expect(db().prepare("SELECT name FROM sqlite_master WHERE name=?").get(t)).toBeTruthy();
});

// ---------------------------------------------------------------- CSV and mapping
test("csv: BOM, CRLF, quotes, delimiters and limits", () => {
  const t = parseCsv('\uFEFFName;City;Notes\r\n"Acme; Ltd";Leeds;"said ""hi""\nline 2"\r\n\r\nBeta;York;\r\n');
  expect(t.delimiter).toBe(";");
  expect(t.headers).toEqual(["Name", "City", "Notes"]);
  expect(t.rows).toEqual([
    ["Acme; Ltd", "Leeds", 'said "hi"\nline 2'],
    ["Beta", "York", ""],
  ]);
  expect(parseCsv("a\tb\n1\t2").rows).toEqual([["1", "2"]]);
  expect(() => parseCsv('name\n"open')).toThrow(/Unclosed/);
  expect(() => parseCsv("name\n")).toThrow(/no data rows/);
  const big = "name\n" + Array.from({ length: maxImportRows + 1 }, (_, i) => "b" + i).join("\n");
  expect(() => parseCsv(big)).toThrow(/10,000/);
});

test("mapping: suggestions, per-row errors with line numbers, sanitising, formula-safe error report", () => {
  const t = parseCsv(
    "Business Name,Category,Town,E-mail,Tel,Web,Stars,Review Count\nAcme,Dental,Leeds,A@B.COM,0113 000 1111,acme.test,4.5,1.234\n,Dental,Leeds,,,,,\nBad Mail,Dental,Leeds,not-an-email,,,,\n<b>Tags</b> Ltd,Dental,Leeds,,,https://t.test,9,5\n=cmd|' /C calc'!A0,Dental,Leeds,,,,,",
  );
  const m = suggestMapping(t.headers);
  expect(m).toMatchObject({ name: 0, industry: 1, city: 2, email: 3, phone: 4, website: 5, rating: 6, reviews: 7 });
  const { valid, errors } = mapRows(t, m, { source: "Test" });
  expect(valid.map((v) => v.row)).toEqual([2, 6]);
  expect(valid[0].profile).toMatchObject({ name: "Acme", email: "a@b.com", website: "https://acme.test", reviews: 1234, source: "Test" });
  expect(errors.map((e) => [e.row, e.field])).toEqual([
    [3, "name"],
    [4, "email"],
    [5, "rating"],
  ]);
  expect(valid[1].profile.name).toBe("=cmd|' /C calc'!A0"); // stored as text, never rendered as HTML
  const csv = errorReportCsv([{ row: 9, field: "name", message: "=HYPERLINK(x)", value: "+1" }]);
  expect(csv).toContain("\"'=HYPERLINK(x)\"");
  expect(() => mapRows(t, {})).toThrow(/business name/);
  const html = mapRows(parseCsv("name\n<script>alert(1)</script>Evil"), { name: 0 }).valid[0].profile.name;
  expect(html).toBe("alert(1)Evil");
});

// ---------------------------------------------------------------- duplicates and the review queue
test("dupKeys agrees with duplicate() on the cases it covers", () => {
  const a = mk({ name: "Acme Dental", city: "Leeds", website: "https://www.acme.test/x", email: "A@x.test" });
  const same = (b: ReturnType<typeof mk>) => dupKeys(a).some((k) => dupKeys(b).includes(k));
  for (const b of [
    mk({ website: "https://acme.test" }),
    mk({ email: "a@X.test" }),
    mk({ phone: a.phone }),
    mk({ name: "ACME dental!", city: "leeds" }),
    mk({ name: "Other", city: "York" }),
  ])
    expect(same(b)).toBe(duplicate(a, b));
  expect(same(mk({ placeId: "z" }))).toBe(false);
});

test("review queue: import → pending → approve adds leads, reject keeps tombstone, duplicates never re-queue", () => {
  lead({ name: "Existing Dental", city: "Leeds", email: "e@exist.test" });
  const res = addCandidates(
    [mk({ name: "Fresh A" }), mk({ name: "Existing Dental", city: "Leeds" }), mk({ name: "Fresh B", email: "e@exist.test" }), mk({ name: "Fresh A" }), mk({ name: "Fresh C" })],
    { source: "Import: test" },
  );
  expect(res.added).toBe(2);
  expect(res.skipped.map((s) => s.reason)).toEqual([
    expect.stringContaining("same name and city as lead “Existing Dental”"),
    expect.stringContaining("same email as lead"),
    expect.stringContaining("pending suggestion"),
  ]);
  const q = listCandidates({});
  expect(q.total).toBe(2);
  expect(q.counts).toEqual({ pending: 2, added: 0, rejected: 0 });
  const a = q.rows.find((r) => r.profile.name === "Fresh A")!;
  const c = q.rows.find((r) => r.profile.name === "Fresh C")!;
  expect(listCandidates({ q: "Fresh C" }).rows.map((r) => r.profile.name)).toEqual(["Fresh C"]);
  expect(listCandidates({ q: "%" }).total).toBe(0); // LIKE wildcards are escaped
  const out = approveCandidates([a.id], new Date("2026-06-10T00:00:00Z"));
  expect(out.added).toHaveLength(1);
  const l = get(out.added[0]);
  expect(l.stage).toBe("New");
  expect(l.events[0].text).toContain("Reviewed and approved");
  expect(setCandidateStatus([c.id], "rejected")).toBe(1);
  // a rejected business is not suggested again by a later search
  expect(addCandidates([mk({ name: c.profile.name, city: c.profile.city })], { source: "x" }).added).toBe(0);
  expect(setCandidateStatus([c.id], "pending")).toBe(1);
  // became a lead by hand while waiting: approval skips it instead of creating a duplicate
  add([c.profile], false);
  const again = approveCandidates([c.id]);
  expect(again.added).toHaveLength(0);
  expect(again.skipped[0].reason).toContain("Duplicate");
});

test("a 10,000-row import dedupes against 5,000 leads without quadratic work", { timeout: 60000 }, () => {
  add(
    Array.from({ length: 5000 }, (_, i) => profile.parse({ name: "Seed " + i, city: "C" + (i % 50), phone: "+4479" + String(1000000 + i), state: "Missing" })),
    false,
  );
  const rows = Array.from({ length: 10000 }, (_, i) =>
    profile.parse({ name: i % 2 ? "Seed " + (i >> 1) : "New " + i, city: i % 2 ? "C" + ((i >> 1) % 50) : "Z", state: "Missing" }),
  );
  const started = performance.now();
  const r = addCandidates(rows, { source: "Import: big" });
  const ms = performance.now() - started;
  expect(r.added).toBe(5000);
  expect(r.skipped).toHaveLength(5000);
  expect(ms).toBeLessThan(5000);
});

test("store.add keeps its behaviour with the O(n) check", () => {
  add([mk({ name: "Same Co", city: "Leeds" })]);
  const ids = add([mk({ name: "Same Co", city: "Leeds" }), mk({ name: "Other Co" }), mk({ name: "Other Co" })]);
  expect(ids).toHaveLength(1);
});

// ---------------------------------------------------------------- robots, SSRF, extraction
test("robots.txt: groups, longest match, wildcards, status handling", () => {
  const r = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: DesignVaultStudio\nDisallow: /secret\n");
  expect(r.allowed("/secret/x")).toBe(false);
  expect(r.allowed("/private/a")).toBe(true); // the named group replaces the * group
  const star = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$");
  expect(star.allowed("/private/a")).toBe(false);
  expect(star.allowed("/private/open/x")).toBe(true);
  expect(star.allowed("/f.pdf")).toBe(false);
  expect(star.allowed("/f.pdf?x=1")).toBe(true);
  expect(parseRobots("User-agent: *\nDisallow: /").allowed("/contact")).toBe(false);
  expect(robotsFor(404, "").allowed("/x")).toBe(true);
  expect(robotsFor(503, "").allowed("/x")).toBe(false);
  expect(allowAll.allowed("/")).toBe(true);
});

test("checkUrl refuses private, loopback, credentialed and odd-port addresses", () => {
  for (const bad of [
    "http://localhost/",
    "http://127.0.0.1/",
    "http://10.0.0.5/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest",
    "http://[::1]/",
    "http://intranet/",
    "ftp://example.com/",
    "https://u:p@example.com/",
    "https://example.com:8443/",
    "file:///etc/passwd",
  ])
    expect(() => checkUrl(bad), bad).toThrow();
  expect(checkUrl("https://www.example.com/a?b=1").hostname).toBe("www.example.com");
  expect(() => checkUrl("https://evil.test/", ["docs.google.com"])).toThrow(/outside/);
});

test("extractFacts reads the page's own public contact facts and records the source URL", () => {
  const facts = extractFacts(fx("good-home.html"), "https://brightside-dental.test/");
  const by = (k: string) => facts.filter((f) => f.kind === k).map((f) => f.value);
  expect(by("email").sort()).toEqual(["hello@brightside-dental.test", "reception@brightside-dental.test", "sales@brightside-dental.test"]);
  expect(by("phone")).toEqual(["+441134960000"]); // the spaced JSON-LD copy is the same number
  expect(by("whatsapp")).toEqual(["+441134960001"]);
  expect(by("social").sort()).toEqual(["https://facebook.com/brightsidedental", "https://instagram.com/brightsidedental", "https://linkedin.com/company/brightside-dental"]);
  expect(by("address").join(" ")).toContain("12 Park Row");
  expect(by("hours")[0]).toContain("Mon");
  expect(facts.every((f) => f.source === "https://brightside-dental.test/")).toBe(true);
  expect(facts.find((f) => f.value.startsWith("hello@"))?.detail).toBe("role address");
  expect(by("email").join()).not.toMatch(/sentry|2x/);
});

// ---------------------------------------------------------------- enrichment and diagnosis
const goodSite = (log?: { url: string; at: number }[], clock?: () => number) =>
  site(
    {
      "https://brightside-dental.test/": fx("good-home.html"),
      "https://brightside-dental.test/robots.txt": "User-agent: *\nDisallow: /team\n",
      "https://brightside-dental.test/contact": fx("good-contact.html"),
      "https://brightside-dental.test/about-us": "<html><body><p>About</p></body></html>",
      "https://brightside-dental.test/services": "<html><body>Services</body></html>",
      "https://brightside-dental.test/old-offer": { status: 404 },
    },
    log,
    clock,
  );

test("enrichment reads home, contact and about; honours robots.txt; never reads login pages; stores sources", async () => {
  const log: { url: string; at: number }[] = [];
  const e = await enrichSite("https://brightside-dental.test/", { fetch: goodSite(log), limiter: free, now: t0 });
  const urls = log.map((l) => l.url);
  expect(urls).toEqual(
    expect.arrayContaining([
      "https://brightside-dental.test/robots.txt",
      "https://brightside-dental.test/",
      "https://brightside-dental.test/contact",
      "https://brightside-dental.test/about-us",
    ]),
  );
  expect(urls.some((u) => u.includes("wp-login"))).toBe(false); // gated
  expect(urls.some((u) => u.endsWith("/team"))).toBe(false); // robots.txt
  expect(e.facts.some((f) => f.kind === "email" && f.source === "https://brightside-dental.test/contact")).toBe(true);
  expect(e.facts.every((f) => f.source.startsWith("https://brightside-dental.test/"))).toBe(true);
  // a healthy site: https, viewport, form, booking link → only the broken link is flagged
  expect(e.diagnosis.map((d) => d.tag)).toEqual(["broken-links"]);
  expect(e.diagnosis[0].detail).toContain("/old-offer");
  expect(db().prepare("SELECT status FROM robots_cache WHERE host='brightside-dental.test'").get()).toEqual({ status: 200 });
});

test("robots.txt that disallows everything stops enrichment; a 5xx robots.txt is treated as keep-out", async () => {
  const blocked = site({ "https://x.test/": "<html></html>", "https://x.test/robots.txt": "User-agent: *\nDisallow: /" });
  await expect(enrichSite("https://x.test/", { fetch: blocked, limiter: free, now: t0 })).rejects.toThrow(/robots\.txt/);
  const broken = site({ "https://y.test/": "<html></html>", "https://y.test/robots.txt": { status: 503 } });
  await expect(enrichSite("https://y.test/", { fetch: broken, limiter: free, now: t0 })).rejects.toThrow(/robots\.txt/);
});

test("login pages and 403s are skipped, never parsed", async () => {
  const f = site({ "https://z.test/": fx("login.html"), "https://z.test/robots.txt": { status: 404 } });
  await expect(enrichSite("https://z.test/", { fetch: f, limiter: free, now: t0 })).rejects.toThrow(/login form/);
  const g = site({ "https://w.test/": { status: 403, body: "no" }, "https://w.test/robots.txt": { status: 404 } });
  await expect(enrichSite("https://w.test/", { fetch: g, limiter: free, now: t0 })).rejects.toThrow(/login/);
});

test("per-host rate limit: requests to one host are spaced; the clock is injectable", async () => {
  let clock = 0;
  const sleeps: number[] = [];
  const limiter = new HostLimiter(1500, () => clock, async (ms) => void (sleeps.push(ms), (clock += ms)));
  const log: { url: string; at: number }[] = [];
  await enrichSite("https://brightside-dental.test/", { fetch: goodSite(log, () => clock), limiter, now: t0 });
  const times = log.map((l) => l.at);
  for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(1500);
  expect(sleeps.length).toBeGreaterThan(3);
  expect(log.length).toBeLessThanOrEqual(14); // robots + 3 pages + at most 8 link checks
});

test("diagnosis tags from recorded HTML of an old site", async () => {
  const f = site({
    "http://old.test/": { body: fx("old-home.html"), ms: 4200 },
    "http://old.test/robots.txt": { status: 404 },
    "http://old.test/missing-page": { status: 404 },
    "http://old.test/gone": { status: 410 },
    "http://old.test/ok": "<html></html>",
  });
  const e = await enrichSite("http://old.test/", { fetch: f, limiter: free, now: t0 });
  expect(e.diagnosis.map((d) => d.tag).sort()).toEqual(["broken-links", "no-booking", "no-contact-form", "no-https", "no-viewport", "old-builder", "slow"]);
  expect(e.diagnosis.find((d) => d.tag === "old-builder")?.detail).toContain("Wix");
  expect(e.diagnosis.find((d) => d.tag === "broken-links")?.detail).toContain("2 of 3");
  expect(pitchLine(e)).toBe("While reviewing your website, I noticed your website opens as “Not secure” in most browsers.");
  // outdated by copyright year and WordPress age, not just by builder
  const p = (html: string) =>
    diagnose({ pages: [{ url: "https://a.test/", html, ms: 100, bytes: 10 }], checked: 0, broken: [], year: 2026 }).find((d) => d.tag === "old-builder")?.detail;
  expect(p('<meta name="viewport" content="width=device-width"><meta name="generator" content="WordPress 4.9.8"><footer>© 2018</footer>')).toContain("WordPress 4.9");
  expect(p("<footer>Copyright 2019 Acme</footer>")).toContain("2019");
  expect(p("<footer>© 2025 Acme</footer>")).toBeUndefined();
  const audit = { date: "d", url: "https://a.test/", findings: [], images: {}, metrics: [{ device: "mobile", performance: 31, seo: 90, accessibility: 90, lcp: "5 s" }] };
  expect(
    diagnose({ pages: [{ url: "https://a.test/", html: "<meta name=viewport content='width=device-width'>", ms: 100, bytes: 10 }], checked: 0, broken: [], year: 2026, audit }).find(
      (d) => d.tag === "slow",
    )?.source,
  ).toBe("https://a.test/");
});

test("applyEnrichment fills only empty profile fields and logs the source", async () => {
  const l = lead({ website: "https://brightside-dental.test/", email: "", phone: "+4478200999999" });
  const e = await enrichSite(l.profile.website, { fetch: goodSite(), limiter: free, now: t0 });
  const filled = applyEnrichment(l, e);
  expect(l.profile.phone).toBe("+4478200999999"); // not overwritten
  expect(l.profile.email).toBe("reception@brightside-dental.test"); // named address beats role address
  expect(filled.join()).toContain("email from https://brightside-dental.test/");
  expect(l.events[0].text).toContain("Website check");
  save(l);
  expect(get(l.id).enrichment?.facts.length).toBeGreaterThan(3);
});

test("enrichment refuses private addresses before any request", async () => {
  const f: Fetcher = async () => {
    throw Error("must not be called");
  };
  await expect(enrichSite("http://169.254.169.254/latest/meta-data", { fetch: f, limiter: free })).rejects.toThrow(/public|standard/);
  await expect(enrichSite("https://localhost/", { fetch: f, limiter: free })).rejects.toThrow(/public/);
});

test("pitch first line uses the site findings when there is no audit finding", () => {
  const l = lead({ website: "http://old.test/", state: "Existing" });
  l.enrichment = { at: t0.toISOString(), site: "http://old.test/", facts: [], skipped: [], diagnosis: [{ tag: "no-viewport", detail: "d", source: "http://old.test/" }] };
  const [r] = renderForLead(["{{finding}}"], l, { origin: "http://s.test", now: t0, sender: "S", unsubscribe: () => "u" } as never);
  expect(r).toBe("While reviewing your website, I noticed your website is not set up for phones.");
});

// ---------------------------------------------------------------- scoring
const oldScore = (l: Lead) => {
  const p = l.profile;
  return l.blocked
    ? 0
    : Math.min(
        100,
        (["Missing", "Social only", "Outdated"].includes(p.state) ? 35 : p.website ? 10 : 0) +
          (p.reviews >= 100 ? 15 : p.reviews >= 30 ? 10 : 0) +
          (p.rating >= 4 ? 10 : 0) +
          (p.phone || p.email ? 15 : 0) +
          (p.services ? 5 : 0) +
          Math.min(20, (l.audit?.findings.length || 0) * 10),
      );
};
test("default weights reproduce the original scoring formula exactly", () => {
  const cases = [{}, { website: "https://a.test", reviews: 120, rating: 4.6, services: "x" }, { state: "Outdated", website: "https://b.test", reviews: 40 }, { phone: "", email: "", state: "Social only" }];
  for (const c of cases) {
    const l = lead({ ...c, name: "Parity " + ++n });
    expect(score(l)).toBe(oldScore(l));
    l.audit = { date: "d", url: "u", findings: ["a", "b", "c"], metrics: [], images: {} };
    expect(score(l)).toBe(oldScore(l));
  }
  expect(score({ ...lead(), blocked: true })).toBe(0);
});

test("explanation lists every contribution and sums to the score; weights are editable", () => {
  const l = lead({ reviews: 120, rating: 4.5, services: "x" });
  l.enrichment = {
    at: "",
    site: "",
    facts: [],
    skipped: [],
    diagnosis: [
      { tag: "no-https", detail: "", source: "" },
      { tag: "slow", detail: "", source: "" },
    ],
  };
  const x = explain(l);
  expect(x.items.map((i) => i.points)).toEqual([35, 15, 10, 15, 5, 5, 5]);
  expect(x.items[0].label).toBe("No website");
  expect(x.total).toBe(Math.min(100, x.items.reduce((s, i) => s + i.points, 0)));
  const cfg = JSON.parse(JSON.stringify(defaultWeights));
  cfg.noContact = -15;
  cfg.diagnosis["no-https"] = 20;
  cfg.diagnosisCap = 20;
  const bare = lead({ phone: "", email: "", name: "No Contact Co" });
  const before = score(bare);
  expect(saveWeights(cfg).leads).toBe(2);
  expect(score(bare)).toBe(Math.max(0, before - 15));
  expect(scoreItems(bare).find((i) => i.label === "No contact info")?.points).toBe(-15);
  expect(db().prepare("SELECT score FROM leads_index WHERE id=?").get(bare.id)).toEqual({ score: score(bare) }); // index re-scored
  // 20 + 5 = 25 exceeds the 20 cap: shown as a separate line so the explanation still adds up
  expect(scoreItems(l, cfg).slice(-1)[0]).toEqual({ label: "Site check cap", points: -5 });
  expect(() => saveWeights({ ...cfg, siteGap: 500 })).toThrow();
  expect(() => saveWeights({ ...cfg, diagnosis: { ...cfg.diagnosis, slow: "x" } })).toThrow();
  resetWeights();
  expect(score(bare)).toBe(before);
});

// ---------------------------------------------------------------- scheduled discovery
function provider(batches: string[][], calls: { n: number } = { n: 0 }): SearchProvider {
  return {
    id: "fake",
    label: "Fake",
    paid: false,
    async search() {
      return (batches[Math.min(calls.n++, batches.length - 1)] ?? []).map((name) => mk({ name, city: "Leeds", phone: "" }));
    },
  };
}
test("saved search runs weekly with an injectable clock and adds only new, non-duplicate businesses to the review queue", async () => {
  const id = saveSearch({ name: "Leeds dentists", industry: "Dental", city: "Leeds" }, t0);
  expect(listSearches()[0].nextRunAt).toBe(days(7).toISOString()); // a new search waits a full interval
  lead({ name: "Known Dental", city: "Leeds" });
  const p = provider([
    ["Alpha Dental", "Known Dental"],
    ["Alpha Dental", "Beta Dental", "Known Dental"],
  ]);
  expect(await runDue({ now: days(6), provider: p })).toEqual([]); // not due yet
  const first = await runDue({ now: days(7), provider: p });
  expect(first[0].result).toMatchObject({ status: "ok", found: 2, added: 1, skipped: 1 });
  expect(await runDue({ now: days(7), provider: p })).toEqual([]); // claimed: a second tick does not run it again
  expect(listSearches()[0].nextRunAt).toBe(days(14).toISOString());
  const second = await runDue({ now: days(14), provider: p });
  expect(second[0].result).toMatchObject({ added: 1, skipped: 2 }); // only Beta is new
  expect(listCandidates({}).rows.map((r) => r.profile.name).sort()).toEqual(["Alpha Dental", "Beta Dental"]);
  expect(listCandidates({}).rows[0].searchId).toBe(id);
  expect(db().prepare("SELECT COUNT(*) n FROM leads").get()).toEqual({ n: 1 }); // nothing went straight into the lead list
  expect(listSearches()[0].runs).toHaveLength(2);
});

test("a failing search retries tomorrow; the schedule switch and the Places reserve stop automatic runs", async () => {
  const id = saveSearch({ name: "Fails", industry: "Dental", city: "Leeds" }, t0);
  const bad: SearchProvider = {
    id: "bad",
    label: "Bad",
    paid: false,
    async search() {
      throw Error("quota exceeded");
    },
  };
  const r = await runSearch(id, { now: days(7), provider: bad });
  expect(r).toMatchObject({ status: "failed", detail: "quota exceeded" });
  expect(listSearches()[0].nextRunAt).toBe(days(8).toISOString());
  saveSourcingSettings({ scheduled: false });
  expect(await runDue({ now: days(9), provider: provider([["X"]]) })).toEqual([]);
  saveSourcingSettings({ scheduled: true });
  // paid provider: 950 of the 1000 free-tier requests used, 100 kept in reserve → automatic run is skipped, not paid for
  reserve("places", 950);
  const paid: SearchProvider = {
    id: "places",
    label: "Google Places",
    paid: true,
    async search() {
      throw Error("must not be called");
    },
  };
  const s = await runSearch(id, { now: days(9), auto: true, provider: paid });
  expect(s.status).toBe("skipped");
  expect(s.detail).toContain("100 are kept in reserve");
  expect(listSearches()[0].lastRunAt).toBe(days(7).toISOString()); // a skipped run is not a run
});

test("a manual paid run needs the cost confirmation; a free provider runs without", async () => {
  const id = saveSearch({ name: "Manual", industry: "Dental", city: "Leeds" }, t0);
  const paid: SearchProvider = { id: "places", label: "Google Places", paid: true, async search() { return []; } };
  setSearchProvider(paid);
  await expect(sourcingPost({ op: "searchRun", id })).rejects.toThrow(/Confirm the Google Places cost/);
  await expect(sourcingPost({ op: "searchRun", id, confirm: true })).resolves.toMatchObject({ result: { status: "ok" } });
  setSearchProvider(provider([["Solo Dental"]]));
  await expect(sourcingPost({ op: "searchRun", id })).resolves.toMatchObject({ result: { added: 1 } });
});

// ---------------------------------------------------------------- sheets
test("google sheets: export-link conversion only, host allow-list, HTML login page rejected", async () => {
  expect(sheetCsvUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit#gid=123")).toBe(
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/export?format=csv&gid=123",
  );
  expect(sheetCsvUrl("https://docs.google.com/spreadsheets/d/e/2PACX-1vAbCdEfGh/pubhtml")).toBe("https://docs.google.com/spreadsheets/d/e/2PACX-1vAbCdEfGh/pub?output=csv");
  for (const bad of [
    "https://evil.test/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit",
    "http://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp",
    "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp",
    "nope",
  ])
    expect(() => sheetCsvUrl(bad)).toThrow();
  let asked: string[] = [];
  const csv: Fetcher = async (url, o) => (
    (asked = [url, ...(o?.allowHosts ?? [])]),
    { status: 200, url, headers: { "content-type": "text/csv" }, body: "name,city\nAcme,Leeds\n", bytes: 20, ms: 1 }
  );
  expect((await fetchSheet("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit", csv)).rows).toEqual([["Acme", "Leeds"]]);
  expect(asked).toContain("docs.google.com");
  const html: Fetcher = async (url) => ({ status: 200, url, headers: { "content-type": "text/html" }, body: "<!doctype html><html>Sign in</html>", bytes: 30, ms: 1 });
  await expect(fetchSheet("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit", html)).rejects.toThrow(/Anyone with the link/);
});

// ---------------------------------------------------------------- merge
test("duplicate groups are found with hash keys, can be dismissed, and merge keeps the history of both", () => {
  const a = lead({ name: "Twin Dental", city: "Leeds", email: "twin@t.test", phone: "+447820000001" });
  const b = lead({ name: "Twin Dental Ltd", city: "Leeds", email: "TWIN@t.test", phone: "+447820000002", website: "https://twin.test", services: "Implants" });
  lead({ name: "Loner" });
  a.events.unshift({ date: "2026-01-02T00:00:00Z", text: "Called, no answer" });
  a.tags = ["vip"];
  a.stage = "Qualified";
  save(a);
  b.events.unshift({ date: "2026-01-03T00:00:00Z", text: "Emailed owner" });
  b.tags = ["dental"];
  b.stage = "Contacted";
  b.sent = 2;
  save(b);
  const g = findDuplicateGroups();
  expect(g.total).toBe(1);
  expect(g.groups[0].leads.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
  expect(g.groups[0].reasons).toContain("same email");
  const d = db();
  const msg = d.prepare("INSERT INTO messages(id,lead_id,channel,kind,body,status,sequence_id,step,created_at) VALUES(?,?,?,?,?,?,?,?,?)");
  msg.run("m-keep", a.id, "email", "first", "x", "sent", "s1", 0, "2026-01-01");
  msg.run("m-clash", b.id, "email", "first", "x", "sent", "s1", 0, "2026-01-01");
  msg.run("m-queued", b.id, "email", "first", "x", "scheduled", null, null, "2026-01-01");
  d.prepare("INSERT INTO tasks(id,lead_id,title,done) VALUES(?,?,?,0)").run("t1", b.id, "Ring back");
  d.prepare("INSERT INTO activity(lead_id,ts,type,detail) VALUES(?,?,?,?)").run(b.id, "2026-01-05", "note", "from drop");
  const merged = mergeLeads({ keep: a.id, drop: b.id, pick: { website: "drop", name: "keep" } }, t0);
  expect(merged.name).toBe("Twin Dental");
  expect(() => get(b.id)).toThrow();
  const m = get(a.id);
  expect(m.profile).toMatchObject({ name: "Twin Dental", website: "https://twin.test", services: "Implants", email: "twin@t.test" });
  expect(m.tags?.sort()).toEqual(["dental", "vip"]);
  expect(m.stage).toBe("Contacted");
  expect(m.sent).toBe(2);
  expect(m.events.map((e) => e.text)).toEqual(expect.arrayContaining(["Called, no answer", "Emailed owner", expect.stringContaining("Merged with duplicate")]));
  const rows = d.prepare("SELECT id,lead_id,status,sequence_id FROM messages ORDER BY id").all() as { id: string; lead_id: string; status: string; sequence_id: string | null }[];
  expect(rows.map((r) => r.lead_id)).toEqual([a.id, a.id, a.id]);
  expect(rows.find((r) => r.id === "m-queued")?.status).toBe("cancelled"); // no double send to one business
  expect(rows.find((r) => r.id === "m-clash")?.sequence_id).toBeNull(); // history kept, unique step index respected
  expect(d.prepare("SELECT lead_id FROM tasks WHERE id='t1'").get()).toEqual({ lead_id: a.id });
  expect(d.prepare("SELECT COUNT(*) n FROM activity WHERE lead_id=?").get(a.id)).toEqual({ n: 1 });
  expect(d.prepare("SELECT COUNT(*) n FROM leads_index WHERE id=?").get(b.id)).toEqual({ n: 0 });
  expect(() => mergeLeads({ keep: a.id, drop: a.id })).toThrow(/two different/);
  // dismissal
  const x = lead({ name: "Pair One", phone: "+447820777777" }),
    y = lead({ name: "Pair Two", phone: "+447820777777" });
  expect(findDuplicateGroups().total).toBe(1);
  dismissGroup([x.id, y.id]);
  expect(findDuplicateGroups().total).toBe(0);
});

test("duplicate scan over 10,000 leads stays fast", { timeout: 60000 }, () => {
  add(
    Array.from({ length: 10000 }, (_, i) => profile.parse({ name: "Perf " + i, city: "C" + (i % 97), phone: "+4470" + String(1000000 + (i % 9990)), state: "Missing" })),
    false,
  );
  const s = performance.now();
  const g = findDuplicateGroups();
  expect(performance.now() - s).toBeLessThan(3000);
  expect(g.total).toBeGreaterThan(0);
});

// ---------------------------------------------------------------- API surface
test("API: inspect → preview → commit → approve, with error report and duplicate report", async () => {
  lead({ name: "Already Here", city: "Leeds" });
  const text = "Business,City,Mail\nNew One,Leeds,one@n.test\nAlready Here,Leeds,\n,Leeds,\nBad,Leeds,nope\nNew Two,Leeds,two@n.test";
  const ins = (await sourcingPost({ op: "inspect", text, label: "spring.csv" })) as { stage: string; suggested: Record<string, number>; rows: number };
  expect(ins.rows).toBe(5);
  expect(ins.suggested).toMatchObject({ name: 0, city: 1, email: 2 });
  const p = (await sourcingPost({ op: "preview", stage: ins.stage, mapping: ins.suggested })) as {
    valid: number;
    fresh: number;
    duplicates: number;
    errorCount: number;
    errorCsv: string;
    duplicateRows: { row: number }[];
  };
  expect(p).toMatchObject({ valid: 3, fresh: 2, duplicates: 1, errorCount: 2 });
  expect(p.duplicateRows[0].row).toBe(3);
  expect(p.errorCsv).toContain("Business name is missing");
  expect(db().prepare("SELECT COUNT(*) n FROM sourcing_candidates").get()).toEqual({ n: 0 }); // preview writes nothing
  const c = (await sourcingPost({ op: "commit", stage: ins.stage, mapping: ins.suggested, defaults: { industry: "Dental" } })) as { added: number };
  expect(c.added).toBe(2);
  await expect(sourcingPost({ op: "commit", stage: ins.stage, mapping: ins.suggested })).rejects.toThrow(/expired/);
  const q = sourcingGet(new URLSearchParams("section=review")) as { rows: { id: string; profile: { industry: string; source: string } }[] };
  expect(q.rows[0].profile.industry).toBe("Dental");
  expect(q.rows[0].profile.source).toBe("spring.csv");
  const done = (await sourcingPost({ op: "approve", ids: q.rows.map((r) => r.id) })) as { added: string[] };
  expect(done.added).toHaveLength(2);
  expect(db().prepare("SELECT COUNT(*) n FROM leads").get()).toEqual({ n: 3 });
  await expect(
    sourcingPost({ op: "inspect", text: "a,b\n1,2" }).then((r) => sourcingPost({ op: "preview", stage: (r as { stage: string }).stage, mapping: {} })),
  ).rejects.toThrow(/business name/);
  await expect(sourcingPost({ op: "approve", ids: ["nope"] })).rejects.toThrow();
  await expect(sourcingPost({ op: "bogus" })).rejects.toThrow(/unavailable/);
});

test("API: enrich uses the injected transport, needs a website, and respects the version", async () => {
  setSourcingFetcher(goodSite(), free);
  const l = lead({ website: "https://brightside-dental.test/", email: "" });
  const r = (await sourcingPost({ op: "enrich", id: l.id, version: l.version })) as { enrichment: { facts: unknown[] }; filled: string[] };
  expect(r.enrichment.facts.length).toBeGreaterThan(3);
  expect(get(l.id).profile.email).toContain("@brightside-dental.test");
  await expect(sourcingPost({ op: "enrich", id: l.id, version: l.version })).rejects.toThrow(/changed/);
  const none = lead();
  await expect(sourcingPost({ op: "enrich", id: none.id, version: none.version })).rejects.toThrow(/website/);
  const view = sourcingGet(new URLSearchParams("section=lead&id=" + l.id)) as { total: number; items: unknown[]; enrichment: unknown };
  expect(view.enrichment).toBeTruthy();
  expect(view.items.length).toBeGreaterThan(2);
});
