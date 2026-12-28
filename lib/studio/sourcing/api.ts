import { randomUUID } from "node:crypto";
import { z } from "zod";
import { get, save } from "../store";
import { parseCsv, type Table } from "./csv";
import { errorReportCsv, mapRows, suggestMapping, targets, type Mapping } from "./mapping";
import { addCandidates, approveCandidates, classify, idList, listCandidates, setCandidateStatus } from "./candidates";
import { applyEnrichment, enrichSite, type Ctx, type HostLimiter } from "./enrich";
import { dismissGroup, findDuplicateGroups, mergeLeads } from "./merge";
import { explain, resetWeights, saveWeights, scoringState } from "./scoring";
import { fetchSheet } from "./sheets";
import { deleteSearch, listSearches, runCost, runSearch, saveSearch, saveSourcingSettings, sourcingSettings } from "./searches";
import type { Fetcher } from "./safe-fetch";

/** Tests replace the HTTP transport; production uses the SSRF-safe fetcher. */
let transport: Fetcher | undefined;
let limiter: HostLimiter | undefined;
export const setSourcingFetcher = (f?: Fetcher, l?: HostLimiter) => void ((transport = f), (limiter = l));
const enrichCtx = (): Ctx => ({ fetch: transport, limiter });

// uploaded tables wait here (10 minutes) between "inspect", "preview" and "commit"
const staged = new Map<string, { table: Table; label: string; at: number }>();
function stage(table: Table, label: string) {
  const now = Date.now();
  for (const [k, v] of staged) if (now - v.at > 600_000) staged.delete(k);
  while (staged.size >= 5) staged.delete(staged.keys().next().value!);
  const id = randomUUID();
  staged.set(id, { table, label, at: now });
  return id;
}
const staging = (id: unknown) => {
  const s = staged.get(z.uuid().parse(id));
  if (!s) throw Error("That upload expired. Load the file again.");
  return s;
};

export function sourcingGet(q: URLSearchParams) {
  const section = q.get("section") ?? "overview";
  if (section === "review")
    return { ...listCandidates({ status: q.get("status") ?? "pending", page: Number(q.get("page")) || 1, size: Number(q.get("size")) || 25, q: q.get("q") ?? "" }) };
  if (section === "searches") return { searches: listSearches(), cost: runCost(), settings: sourcingSettings() };
  if (section === "duplicates") return findDuplicateGroups(Number(q.get("page")) || 1, 20);
  if (section === "settings") return { ...scoringState() };
  if (section === "lead") {
    const l = get(z.uuid().parse(q.get("id")));
    return { ...explain(l), enrichment: l.enrichment ?? null, website: l.profile.website };
  }
  return { counts: listCandidates({ status: "pending", size: 25 }).counts, targets: targets.map(({ key, label, ...t }) => ({ key, label, required: "required" in t })) };
}

const mappingSchema = z.record(z.string(), z.number().int().min(0).max(200)).default({});
const defaultsSchema = z
  .object({ source: z.string().trim().max(80).optional(), industry: z.string().trim().max(80).optional(), city: z.string().trim().max(120).optional() })
  .default({});

function preview(b: Record<string, unknown>) {
  const s = staging(b.stage);
  const mapping = mappingSchema.parse(b.mapping) as Mapping;
  const defaults = defaultsSchema.parse(b.defaults);
  const { valid, errors } = mapRows(s.table, mapping, { ...defaults, source: defaults.source || s.label });
  const { fresh, skipped } = classify(valid.map((v) => v.profile));
  return { s, mapping, defaults, valid, errors, fresh, skipped };
}

export async function sourcingPost(b: Record<string, unknown>) {
  const op = z.string().parse(b.op);
  switch (op) {
    case "inspect": {
      const label = z.string().trim().max(80).default("Import").parse(b.label ?? "Import");
      const table = b.sheet ? await fetchSheet(z.string().max(500).parse(b.sheet), transport) : parseCsv(z.string().max(5_000_000).parse(b.text));
      return {
        stage: stage(table, b.sheet ? "Google Sheet" : label),
        headers: table.headers,
        rows: table.rows.length,
        sample: table.rows.slice(0, 5),
        suggested: suggestMapping(table.headers),
      };
    }
    case "preview": {
      const p = preview(b);
      return {
        total: p.s.table.rows.length,
        valid: p.valid.length,
        fresh: p.fresh.length,
        duplicates: p.skipped.length,
        duplicateRows: p.skipped.slice(0, 50).map((d) => ({ row: p.valid[d.index].row, name: d.name, reason: d.reason })),
        errorCount: p.errors.length,
        errors: p.errors.slice(0, 100),
        errorCsv: p.errors.length ? errorReportCsv(p.errors) : "",
        sample: p.fresh.slice(0, 10).map((i) => p.valid[i].profile),
      };
    }
    case "commit": {
      const p = preview(b);
      const res = addCandidates(p.valid.map((v) => v.profile), { source: "Import: " + p.s.label });
      staged.delete(z.uuid().parse(b.stage));
      return {
        message: `${res.added} sent to review · ${res.skipped.length} duplicates skipped · ${p.errors.length} rows with errors`,
        added: res.added,
        duplicates: res.skipped.length,
        errorCount: p.errors.length,
        errorCsv: p.errors.length ? errorReportCsv(p.errors) : "",
      };
    }
    case "approve": {
      const r = approveCandidates(idList(b.ids));
      return { message: `${r.added.length} added to leads` + (r.skipped.length ? ` · ${r.skipped.length} skipped as duplicates` : ""), ...r };
    }
    case "reject":
    case "restore": {
      const n = setCandidateStatus(idList(b.ids), op === "reject" ? "rejected" : "pending");
      return { message: n + (op === "reject" ? " rejected" : " restored to the queue"), changed: n };
    }
    case "searchSave":
      return { id: saveSearch(b), message: "Search saved" };
    case "searchDelete":
      deleteSearch(z.uuid().parse(b.id));
      return { message: "Search deleted" };
    case "searchRun": {
      const cost = runCost();
      if (cost.paid && b.confirm !== true) throw Error(`Confirm the ${cost.label} cost first`);
      const r = await runSearch(z.uuid().parse(b.id));
      return { result: r, message: r.status === "ok" ? `${r.added} new for review (${r.skipped} already known)` : r.status + ": " + r.detail };
    }
    case "searchSettings":
      return { settings: saveSourcingSettings({ scheduled: b.scheduled, reserve: b.reserve }), message: "Saved" };
    case "mergeDuplicates": {
      const r = mergeLeads(b);
      return { ...r, message: "Merged into " + r.name };
    }
    case "dismissDuplicates":
      dismissGroup(z.array(z.uuid()).min(2).max(50).parse(b.ids));
      return { message: "Marked as different businesses" };
    case "enrich": {
      const l = get(z.uuid().parse(b.id));
      if (l.version !== Number(b.version)) throw Error("Record changed. Refresh before editing.");
      if (!l.profile.website) throw Error("Add the business website first");
      const e = await enrichSite(l.profile.website, { ...enrichCtx(), audit: l.audit });
      const filled = applyEnrichment(l, e);
      save(l);
      return { message: `${e.facts.length} contact facts, ${e.diagnosis.length} findings` + (filled.length ? ` · filled ${filled.length} empty field${filled.length === 1 ? "" : "s"}` : ""), enrichment: e, filled };
    }
    case "scoringSave":
      return { ...saveWeights(b.weights), message: "Scoring saved and every lead re-scored" };
    case "scoringReset":
      return { ...resetWeights(), message: "Scoring reset to the defaults" };
    default:
      throw Error("Action unavailable");
  }
}

