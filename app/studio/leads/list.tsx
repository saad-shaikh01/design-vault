"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  KanbanSquare,
  Save,
  Search,
  Table2,
  Tag,
  X,
} from "lucide-react";
import { stages, states } from "../../../lib/studio/model";
import { Select, type Option } from "../select";
import { post } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Board } from "./board";
import { moveCard, type Card, type Column } from "./board-logic";
import {
  columnKeys,
  columnLabels,
  setColumns,
  useColumns,
  type ColumnKey,
} from "./table-columns";
import "./leads.css";
import { FieldFilter } from "../crm/field-filter";
import { TagChip } from "../crm/tag-colours";

type Row = {
  id: string;
  name: string;
  industry: string;
  city: string;
  stage: string;
  state: string;
  score: number;
  source: string;
  tags: string;
  created: string;
  email: string;
  phone: string;
  last_activity: string;
  next_action_at: string;
  suppressed: number;
};
type Facet = { value: string; count: number }[];
type View = { id: string; name: string; query: string; builtin: boolean };
type Data = {
  view: "table" | "board";
  items?: Row[];
  columns?: Column[];
  total: number;
  page?: number;
  pages?: number;
  size?: number;
  facets: Record<string, Facet>;
  views: View[];
  tags: string[];
};
type BulkResult = {
  reasons?: Record<string, number>;
  changed: number;
  skipped: number;
  previous: { id: string; stage: string }[];
};

const announce = () => window.dispatchEvent(new Event("studio:changed"));
const api = "/api/studio/leads";
const lists = [
  "stage",
  "website",
  "industry",
  "city",
  "source",
  "channel",
  "due",
  "tag",
  "field",
] as const;
const channelOptions: Option[] = [
  { value: "never", label: "Never contacted" },
  { value: "drafted", label: "Drafted" },
  { value: "scheduled", label: "Scheduled" },
  { value: "sent", label: "Sent" },
  { value: "replied", label: "Replied" },
];
const dueOptions: Option[] = [
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
];
const sortOptions: Option[] = [
  { value: "created:desc", label: "Newest first" },
  { value: "score:desc", label: "Score, high to low" },
  { value: "score:asc", label: "Score, low to high" },
  { value: "name:asc", label: "Name, A to Z" },
  { value: "name:desc", label: "Name, Z to A" },
  { value: "activity:desc", label: "Last activity" },
  { value: "next:asc", label: "Next action, soonest" },
];
const sizeOptions: Option[] = ["25", "50", "100"].map((v) => ({
  value: v,
  label: v + " per page",
}));
const toggles = [
  ["email", "Has email"],
  ["phone", "Has phone"],
  ["suppressed", "Suppressed"],
] as const;
const columnOptions: Option[] = columnKeys.map((k) => ({
  value: k,
  label: columnLabels[k],
}));
const facetOptions = (f: Facet = [], picked: string[]): Option[] => {
  const seen = new Set(f.map((x) => x.value));
  return [
    ...f.map((x) => ({ value: x.value, label: x.value, count: x.count })),
    ...picked
      .filter((p) => !seen.has(p))
      .map((p) => ({ value: p, label: p, count: 0 })),
  ];
};
const day = (s: string) => (s ? s.slice(0, 10) : "—");

const cells: Record<ColumnKey, (r: Row) => React.ReactNode> = {
  stage: (r) => (
    <>
      <span className="lv-stage">{r.stage}</span>
      {r.suppressed ? <span className="lv-flag">Suppressed</span> : null}
    </>
  ),
  website: (r) => r.state,
  score: (r) => r.score,
  contact: (r) => r.email || r.phone || "—",
  industry: (r) => r.industry || "—",
  city: (r) => r.city || "—",
  source: (r) => r.source || "—",
  tags: (r) =>
    r.tags
      ? r.tags
          .split(",")
          .filter(Boolean)
          .map((t) => (
            <TagChip key={t} name={t} className="lv-tag" />
          ))
      : "—",
  activity: (r) => day(r.last_activity),
  next: (r) => day(r.next_action_at),
  created: (r) => day(r.created),
};
const cellClass: Partial<Record<ColumnKey, string>> = {
  score: "lv-num",
  contact: "lv-contact",
};

export function LeadsList() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const ask = useAsk();
  const qs = params.toString();
  const view = params.get("view") === "board" ? "board" : "table";
  const visible = useColumns();
  const [boardLimit, setBoardLimit] = useState(20);
  const [result, setResult] = useState<{
    key: string;
    data?: Data;
    error: string;
  }>({ key: "", error: "" });
  const [shown, setShown] = useState<Data>();
  const [sel, setSel] = useState<{
    qs: string;
    ids: Set<string>;
    all: boolean;
  }>({ qs: "", ids: new Set(), all: false });
  const [typed, setTyped] = useState<{ from: string; text: string }>({
    from: params.get("q") ?? "",
    text: params.get("q") ?? "",
  });
  const [viewName, setViewName] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const key = qs + "#" + retry + "#" + boardLimit;
  const busy = result.key !== key;
  const error = busy ? "" : result.error;
  // a result of the other view is never shown; the skeleton covers the switch
  const data = shown?.view === view ? shown : undefined;
  // selection belongs to one result set; a new query starts empty
  const picked = sel.qs === qs ? sel.ids : new Set<string>();
  const allMatching = sel.qs === qs && sel.all;
  const setPicked = (ids: Set<string>) => setSel({ qs, ids, all: false });
  // keep the search box in step with back/forward navigation
  const urlQ = params.get("q") ?? "";
  if (typed.from !== urlQ) setTyped({ from: urlQ, text: urlQ });
  const search = typed.text;
  const setSearch = (text: string) => setTyped({ from: urlQ, text });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const get = (k: string) => params.get(k) ?? "";
  const list = (k: string) => get(k).split(",").filter(Boolean);

  const set = useCallback(
    (changes: Record<string, string | null>, keepPage = false) => {
      const next = new URLSearchParams(qs);
      for (const [k, v] of Object.entries(changes)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      if (!keepPage && !("page" in changes)) next.delete("page");
      const s = next.toString();
      router.push(s ? `${path}?${s}` : path, { scroll: false });
    },
    [qs, path, router],
  );

  // the URL is the single source of truth; every change refetches and aborts the previous request
  useEffect(() => {
    const ctl = new AbortController();
    const q = new URLSearchParams(qs);
    q.delete("view");
    if (view === "board") {
      q.set("board", "1");
      q.set("limit", String(boardLimit));
    }
    fetch(api + "?" + q, { signal: ctl.signal })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw Error(j.error || "Request failed");
        return { ...j, view } as Data;
      })
      .then((j) => {
        setShown(j);
        setResult({ key, data: j, error: "" });
      })
      .catch((e) => {
        if (e.name !== "AbortError")
          setResult({ key, error: e.message || "Request failed" });
      });
    return () => ctl.abort();
  }, [qs, key, view, boardLimit]);

  const typing = (v: string) => {
    setSearch(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => set({ q: v.trim() || null }), 250);
  };
  const filterKeys = [...lists, "q", "min", "max", ...toggles.map((t) => t[0])];
  const active = filterKeys.some((k) => get(k));
  const clear = () => {
    const next: Record<string, string | null> = {};
    for (const k of filterKeys) next[k] = null;
    setSearch("");
    set(next);
  };
  const sort = get("sort") || "created:desc";
  const size = get("size") || "25";
  const rows = data?.items ?? [];
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const count = allMatching ? (data?.total ?? 0) : picked.size;
  const exportHref = () => {
    const next = new URLSearchParams(qs);
    next.delete("page");
    next.delete("view");
    next.set("format", "csv");
    if (!allMatching && picked.size) next.set("ids", [...picked].join(","));
    return api + "?" + next;
  };
  const saveView = async () => {
    const name = viewName.trim();
    if (!name) return;
    const next = new URLSearchParams(qs);
    next.delete("page");
    const r = await fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "saveView", name, query: next.toString() }),
    });
    if (r.ok) {
      const j = await r.json();
      setShown((d) => d && { ...d, views: j.views });
      setViewName("");
      setNotice(`View “${name}” saved`);
    } else setNotice("Could not save the view");
  };
  const selectAllMatching = () => {
    setSel({ qs, ids: new Set(rows.map((r) => r.id)), all: true });
  };
  const facet = (k: string, picked: string[]) =>
    facetOptions(data?.facets[k], picked);
  const refresh = () => setRetry((n) => n + 1);

  // ---- bulk actions -------------------------------------------------------
  const target = () =>
    allMatching || picked.size > 2000
      ? { query: qs }
      : { ids: [...picked] };
  const fail = (e: unknown) =>
    toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
  const undoMoves = (previous: BulkResult["previous"]) =>
    previous.length > 0 && previous.length <= 2000
      ? {
          label: "Undo",
          run: async () => {
            try {
              await post(api, {
                op: "move",
                moves: previous.map((p) => ({ id: p.id, stage: p.stage })),
              });
              toast(`Restored ${previous.length} ${previous.length === 1 ? "lead" : "leads"}`);
            } catch (e) {
              fail(e);
            }
            refresh();
            announce();
          },
        }
      : undefined;
  const bulkStage = async (stage: string) => {
    try {
      const r = await post<BulkResult>(api, {
        op: "bulk",
        action: "stage",
        stage,
        ...target(),
      });
      toast(
        r.changed
          ? `${r.changed} ${r.changed === 1 ? "lead" : "leads"} moved to ${stage}`
          : `Already in ${stage}`,
        { action: undoMoves(r.previous) },
      );
      setPicked(new Set());
      refresh();
      announce();
    } catch (e) {
      fail(e);
    }
  };
  const bulkTag = async () => {
    const tag = await ask.prompt({
      title: `Add a tag to ${count.toLocaleString()} ${count === 1 ? "lead" : "leads"}`,
      body: "Tags help you filter and build saved views. Existing tags stay.",
      confirm: "Add tag",
      input: { label: "Tag", placeholder: "e.g. spring-campaign", max: 30 },
    });
    if (!tag) return;
    try {
      const r = await post<BulkResult>(api, {
        op: "bulk",
        action: "tag",
        tag,
        ...target(),
      });
      toast(
        r.changed
          ? `Tag “${tag}” added to ${r.changed} ${r.changed === 1 ? "lead" : "leads"}`
          : `All selected leads already have “${tag}”`,
      );
      setPicked(new Set());
      refresh();
    } catch (e) {
      fail(e);
    }
  };
  const bulkDrafts = async () => {
    const n = count;
    const ok = await ask.confirm({
      title: `Generate email drafts for ${n.toLocaleString()} ${n === 1 ? "lead" : "leads"}?`,
      body: (
        <>
          <p>
            One draft per lead is created from the default first-email template. Leads without an email address, a current pitch link or that
            are suppressed are skipped, and leads that already have a draft are not duplicated.
          </p>
          <p>Nothing is approved or sent. Review the drafts in the Outbox.</p>
        </>
      ),
      confirm: "Generate drafts",
    });
    if (!ok) return;
    try {
      const r = await post<BulkResult>(api, {
        op: "bulk",
        action: "drafts",
        channel: "email",
        ...target(),
      });
      const why = Object.entries(r.reasons ?? {})
        .map(([k, v]) => `${v} ${k}`)
        .join("; ");
      toast(
        `${r.changed} ${r.changed === 1 ? "draft" : "drafts"} created${r.skipped ? ` · ${r.skipped} skipped (${why})` : ""}`,
        {
          action: r.changed
            ? { label: "Open outbox", run: () => router.push("/studio/outbox?status=draft") }
            : undefined,
        },
      );
      setPicked(new Set());
      announce();
    } catch (e) {
      fail(e);
    }
  };
  // sequences for the "Add to sequence" menu, loaded when a selection exists
  const [seqs, setSeqs] = useState<{ id: string; name: string; active: boolean; steps: number }[]>();
  useEffect(() => {
    if (count === 0 || seqs) return;
    fetch("/api/studio/sequences", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { sequences: { id: string; name: string; active: boolean; steps: unknown[] }[] }) =>
        setSeqs(j.sequences.map((q) => ({ id: q.id, name: q.name, active: q.active, steps: q.steps.length }))),
      )
      .catch(() => setSeqs([]));
  }, [count, seqs]);
  const bulkSequence = async (sequenceId: string) => {
    const seq = seqs?.find((q) => q.id === sequenceId);
    if (!seq) return;
    const n = count;
    const ok = await ask.confirm({
      title: `Add ${n.toLocaleString()} ${n === 1 ? "lead" : "leads"} to “${seq.name}”?`,
      body: (
        <>
          <p>
            They wait in the sequence until you approve the batch on the Sequences page. Nothing is scheduled or sent by adding them. Suppressed leads,
            leads that replied, are in a later stage or already ran this sequence are skipped.
          </p>
        </>
      ),
      confirm: "Add to sequence",
    });
    if (!ok) return;
    try {
      const r = await post<BulkResult>(api, { op: "bulk", action: "sequence", sequenceId, ...target() });
      const why = Object.entries(r.reasons ?? {})
        .map(([k, v]) => `${v} ${k}`)
        .join("; ");
      toast(`${r.changed} ${r.changed === 1 ? "lead" : "leads"} added, waiting for approval${r.skipped ? ` · ${r.skipped} skipped (${why})` : ""}`, {
        action: r.changed ? { label: "Review and approve", run: () => router.push("/studio/sequences?sequence=" + sequenceId + "&status=waiting") } : undefined,
      });
      setPicked(new Set());
      announce();
    } catch (e) {
      fail(e);
    }
  };
  const bulkSchedule = async () => {
    const n = count;
    const d = new Date(Date.now() + 3600_000);
    d.setMinutes(0, 0, 0);
    let when = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const ok = await ask.confirm({
      title: `Approve and schedule drafts for ${n.toLocaleString()} ${n === 1 ? "lead" : "leads"}?`,
      body: (
        <>
          <p>
            Their existing drafts are approved and scheduled for the time below. The worker sends them inside your send window and daily caps; leads
            without a draft, or that cannot be contacted, are skipped.
          </p>
          <label className="st-dialog-input">
            Send at
            <input type="datetime-local" defaultValue={when} onChange={(e) => (when = e.target.value)} />
          </label>
        </>
      ),
      confirm: "Approve and schedule",
    });
    if (!ok) return;
    const at = new Date(when);
    if (Number.isNaN(at.getTime())) return fail(Error("Choose a valid time"));
    try {
      const r = await post<BulkResult>(api, { op: "bulk", action: "schedule", at: at.toISOString(), ...target() });
      const why = Object.entries(r.reasons ?? {})
        .map(([k, v]) => `${v} ${k}`)
        .join("; ");
      toast(`${r.changed} ${r.changed === 1 ? "message" : "messages"} scheduled${r.skipped ? ` · ${r.skipped} skipped (${why})` : ""}`, {
        action: r.changed ? { label: "Open outbox", run: () => router.push("/studio/outbox?status=approved,scheduled") } : undefined,
      });
      setPicked(new Set());
      announce();
    } catch (e) {
      fail(e);
    }
  };
  const bulkSuppress = async () => {
    const n = count;
    const ok = await ask.confirm({
      title: `Suppress ${n.toLocaleString()} ${n === 1 ? "lead" : "leads"}?`,
      body: (
        <>
          <p>
            {n.toLocaleString()} {n === 1 ? "lead is" : "leads are"} marked do not
            contact. Private pitch links close and follow-ups are cleared.
          </p>
          <p>This cannot be undone from the list.</p>
        </>
      ),
      confirm: `Suppress ${n.toLocaleString()} ${n === 1 ? "lead" : "leads"}`,
      tone: "danger",
    });
    if (!ok) return;
    try {
      const r = await post<BulkResult>(api, {
        op: "bulk",
        action: "suppress",
        ...target(),
      });
      toast(`${r.changed} ${r.changed === 1 ? "lead" : "leads"} suppressed`);
      setPicked(new Set());
      refresh();
      announce();
    } catch (e) {
      fail(e);
    }
  };

  // ---- board moves ----------------------------------------------------------
  const moveOne = async (card: Card, to: string) => {
    const from = card.stage;
    if (from === to) return;
    setShown((d) =>
      d?.columns ? { ...d, columns: moveCard(d.columns, card.id, to) } : d,
    );
    try {
      await post(api, { op: "move", moves: [{ id: card.id, stage: to }] });
      toast(`${card.name} moved to ${to}`, {
        action: {
          label: "Undo",
          run: async () => {
            try {
              await post(api, {
                op: "move",
                moves: [{ id: card.id, stage: from }],
              });
            } catch (e) {
              fail(e);
            }
            refresh();
            announce();
          },
        },
      });
      announce();
    } catch (e) {
      fail(e);
    }
    refresh();
  };

  const columns = data?.columns;
  const boardMore =
    !!columns &&
    boardLimit < 100 &&
    columns.some((c) => c.items.length < c.total);
  const showTable = view === "table";

  return (
    <div className="leads">
      <h1>Leads</h1>
      <p className="lv-sub" aria-live="polite">
        {data
          ? `${data.total.toLocaleString()} ${data.total === 1 ? "lead" : "leads"}`
          : "Loading…"}
        {active ? " match your filters" : ""}
      </p>

      <div className="lv-bar" role="search">
        <label className="lv-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search leads"
            placeholder="Name, city, industry, email, phone, services"
            value={search}
            onChange={(e) => typing(e.target.value)}
          />
        </label>
        <div className="lv-seg" role="group" aria-label="Layout">
          <button
            type="button"
            aria-pressed={showTable}
            onClick={() => set({ view: null }, true)}
          >
            <Table2 size={15} aria-hidden="true" /> Table
          </button>
          <button
            type="button"
            aria-pressed={!showTable}
            onClick={() => set({ view: "board" }, true)}
          >
            <KanbanSquare size={15} aria-hidden="true" /> Board
          </button>
        </div>
        <Select
          label="Views"
          multiple={false}
          summary="Views"
          value={[]}
          options={(data?.views ?? shown?.views ?? []).map((v) => ({
            value: v.query,
            label: v.name,
          }))}
          onChange={([q]) => {
            router.push(q ? `${path}?${q}` : path, { scroll: false });
          }}
        />
        <Select
          label="Sort"
          options={sortOptions}
          value={[sort]}
          onChange={([v]) => set({ sort: v === "created:desc" ? null : v })}
        />
        {showTable && (
          <>
            <Select
              label="Page size"
              options={sizeOptions}
              value={[size]}
              onChange={([v]) => set({ size: v === "25" ? null : v })}
            />
            <Select
              multiple
              label="Columns"
              summary="Columns"
              options={columnOptions}
              value={visible}
              onChange={(v) =>
                v.length &&
                setColumns(columnKeys.filter((k) => v.includes(k)))
              }
            />
          </>
        )}
      </div>
      <div className="lv-filters" role="group" aria-label="Filters">
        <Select
          multiple
          label="Stage"
          options={stages.map((s) => ({
            value: s,
            label: s,
            count: data?.facets.stage?.find((f) => f.value === s)?.count,
          }))}
          value={list("stage")}
          onChange={(v) => set({ stage: v.join(",") || null })}
        />
        <Select
          multiple
          label="Website"
          options={states.map((s) => ({
            value: s,
            label: s,
            count: data?.facets.website?.find((f) => f.value === s)?.count,
          }))}
          value={list("website")}
          onChange={(v) => set({ website: v.join(",") || null })}
        />
        <Select
          multiple
          label="Industry"
          options={facet("industry", list("industry"))}
          value={list("industry")}
          onChange={(v) => set({ industry: v.join(",") || null })}
        />
        <Select
          multiple
          label="City"
          options={facet("city", list("city"))}
          value={list("city")}
          onChange={(v) => set({ city: v.join(",") || null })}
        />
        <Select
          multiple
          label="Source"
          options={facet("source", list("source"))}
          value={list("source")}
          onChange={(v) => set({ source: v.join(",") || null })}
        />
        <Select
          multiple
          label="Channel"
          options={channelOptions}
          value={list("channel")}
          onChange={(v) => set({ channel: v.join(",") || null })}
        />
        <Select
          multiple
          label="Follow-up"
          options={dueOptions}
          value={list("due")}
          onChange={(v) => set({ due: v.join(",") || null })}
        />
        {(data?.tags.length ?? 0) > 0 && (
          <Select
            multiple
            label="Tag"
            options={data!.tags.map((t) => ({ value: t, label: t }))}
            value={list("tag")}
            onChange={(v) => set({ tag: v.join(",") || null })}
          />
        )}
        <FieldFilter value={list("field")} onChange={(v) => set({ field: v.join(",") || null })} />
        <label className="lv-score">
          Score
          <input
            type="number"
            min={0}
            max={100}
            aria-label="Minimum score"
            placeholder="0"
            value={get("min")}
            onChange={(e) => set({ min: e.target.value || null })}
          />
          –
          <input
            type="number"
            min={0}
            max={100}
            aria-label="Maximum score"
            placeholder="100"
            value={get("max")}
            onChange={(e) => set({ max: e.target.value || null })}
          />
        </label>
        {toggles.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className="lv-chip"
            aria-pressed={get(k) === "1"}
            onClick={() => set({ [k]: get(k) === "1" ? null : "1" })}
          >
            {label}
          </button>
        ))}
        {active && (
          <button type="button" className="lv-clear" onClick={clear}>
            <X size={14} aria-hidden="true" /> Clear filters
          </button>
        )}
      </div>

      <div className="lv-actions">
        {showTable && count > 0 ? (
          <>
            <strong>{count.toLocaleString()} selected</strong>
            {!allMatching &&
              allOnPage &&
              data &&
              data.total > rows.length && (
                <button type="button" onClick={selectAllMatching}>
                  Select all {data.total.toLocaleString()} matching
                </button>
              )}
            <Select
              label="Set stage"
              summary="Set stage"
              options={stages.map((s) => ({ value: s, label: s }))}
              value={[]}
              onChange={([s]) => void bulkStage(s)}
            />
            <button type="button" onClick={() => void bulkTag()}>
              <Tag size={15} aria-hidden="true" /> Add tag
            </button>
            <button type="button" onClick={() => void bulkDrafts()}>
              Generate drafts
            </button>
            <button type="button" onClick={() => void bulkSchedule()}>
              Approve and schedule
            </button>
            <Select
              label="Add to sequence"
              summary="Add to sequence"
              disabled={!seqs?.some((q) => q.active)}
              options={(seqs ?? []).filter((q) => q.active).map((q) => ({ value: q.id, label: q.name }))}
              value={[]}
              onChange={([id]) => void bulkSequence(id)}
            />
            <button
              type="button"
              className="lv-danger"
              onClick={() => void bulkSuppress()}
            >
              Suppress
            </button>
            <a className="lv-button" href={exportHref()} download>
              <Download size={15} aria-hidden="true" /> Export CSV
            </a>
            <button type="button" onClick={() => setPicked(new Set())}>
              Clear selection
            </button>
          </>
        ) : (
          <a className="lv-button" href={exportHref()} download>
            <Download size={15} aria-hidden="true" /> Export{" "}
            {active ? "matching" : "all"} as CSV
          </a>
        )}
        <span className="lv-spacer" />
        <form
          className="lv-save"
          onSubmit={(e) => {
            e.preventDefault();
            void saveView();
          }}
        >
          <input
            aria-label="View name"
            placeholder="Name this view"
            value={viewName}
            onChange={(e) => setViewName(e.target.value)}
            maxLength={60}
          />
          <button type="submit" disabled={!viewName.trim()}>
            <Save size={14} aria-hidden="true" /> Save view
          </button>
        </form>
      </div>
      <p className="lv-notice" role="status">
        {notice}
      </p>

      {error ? (
        <div className="lv-state" role="alert">
          <strong>Could not load leads</strong>
          <span>{error}</span>
          <button type="button" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : data && data.total === 0 && !busy ? (
        <div className="lv-state">
          <strong>
            {active ? "No leads match these filters" : "No leads yet"}
          </strong>
          <span>
            {active
              ? "Loosen a filter or clear them all."
              : "Add leads from the dashboard, Discover or a CSV import, then they appear here."}
          </span>
          {active ? (
            <button type="button" onClick={clear}>
              Clear filters
            </button>
          ) : (
            <Link className="lv-button" href="/studio/add">
              Add leads
            </Link>
          )}
        </div>
      ) : !showTable ? (
        columns ? (
          <Board
            columns={columns}
            busy={busy}
            onMove={(c, to) => void moveOne(c, to)}
            canMore={boardMore}
            onMore={() => setBoardLimit((n) => Math.min(100, n + 20))}
          />
        ) : (
          <div className="bd-skeleton" aria-hidden="true">
            {stages.slice(0, 6).map((s) => (
              <span key={s} />
            ))}
          </div>
        )
      ) : (
        <div className="lv-table" data-busy={busy} aria-busy={busy}>
          <table>
            <caption className="lv-hidden">
              Leads, page {data?.page ?? 1}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="lv-pick">
                  <input
                    type="checkbox"
                    aria-label="Select all leads on this page"
                    checked={allOnPage}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked
                          ? new Set(rows.map((r) => r.id))
                          : new Set(),
                      )
                    }
                  />
                </th>
                <th scope="col">Lead</th>
                {visible.map((k) => (
                  <th
                    scope="col"
                    key={k}
                    className={k === "score" ? "lv-num" : undefined}
                  >
                    {columnLabels[k]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data ? rows : Array.from({ length: 8 }, () => null)).map(
                (r, i) =>
                  r ? (
                    <tr key={r.id} data-picked={picked.has(r.id)}>
                      <td className="lv-pick">
                        <input
                          type="checkbox"
                          aria-label={`Select ${r.name}`}
                          checked={picked.has(r.id)}
                          onChange={(e) => {
                            const n = new Set(picked);
                            if (e.target.checked) n.add(r.id);
                            else n.delete(r.id);
                            setPicked(n);
                          }}
                        />
                      </td>
                      <th scope="row">
                        <Link className="lv-name" href={`/studio/leads/${r.id}`}>
                          {r.name}
                        </Link>
                        <span className="lv-meta">
                          {[r.industry, r.city].filter(Boolean).join(" · ") ||
                            "—"}
                        </span>
                      </th>
                      {visible.map((k) => (
                        <td key={k} className={cellClass[k]}>
                          {cells[k](r)}
                        </td>
                      ))}
                    </tr>
                  ) : (
                    <tr key={i} className="lv-skeleton" aria-hidden="true">
                      <td colSpan={visible.length + 2}>
                        <span />
                      </td>
                    </tr>
                  ),
              )}
            </tbody>
          </table>
        </div>
      )}

      {showTable && data && data.total > 0 && (
        <nav className="lv-pages" aria-label="Pagination">
          <button
            type="button"
            disabled={(data.page ?? 1) <= 1}
            onClick={() =>
              set(
                {
                  page: (data.page ?? 1) > 2 ? String((data.page ?? 1) - 1) : null,
                },
                true,
              )
            }
          >
            Previous
          </button>
          <span aria-live="polite">
            Page {data.page} of {data.pages}
          </span>
          <button
            type="button"
            disabled={(data.page ?? 1) >= (data.pages ?? 1)}
            onClick={() => set({ page: String((data.page ?? 1) + 1) }, true)}
          >
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
