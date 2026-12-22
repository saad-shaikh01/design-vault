"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Save, Search, X } from "lucide-react";
import { stages, states } from "../../../lib/studio/model";
import { Select, type Option } from "./select";
import "../studio.css";
import "./leads.css";

type Row = {
  id: string;
  name: string;
  industry: string;
  city: string;
  stage: string;
  state: string;
  score: number;
  email: string;
  phone: string;
  last_activity: string;
  next_action_at: string;
  suppressed: number;
};
type Facet = { value: string; count: number }[];
type View = { id: string; name: string; query: string; builtin: boolean };
type Data = {
  items: Row[];
  total: number;
  page: number;
  pages: number;
  size: number;
  facets: Record<string, Facet>;
  views: View[];
  tags: string[];
};

const lists = [
  "stage",
  "website",
  "industry",
  "city",
  "source",
  "channel",
  "due",
  "tag",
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

export function LeadsList() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const qs = params.toString();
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
  const key = qs + "#" + retry;
  const busy = result.key !== key;
  const error = busy ? "" : result.error;
  const data = shown;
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
    fetch("/api/studio/leads?" + qs, { signal: ctl.signal })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw Error(j.error || "Request failed");
        return j as Data;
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
  }, [qs, key]);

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
    next.set("format", "csv");
    if (!allMatching && picked.size) next.set("ids", [...picked].join(","));
    return "/api/studio/leads?" + next;
  };
  const saveView = async () => {
    const name = viewName.trim();
    if (!name) return;
    const next = new URLSearchParams(qs);
    next.delete("page");
    const r = await fetch("/api/studio/leads", {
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

  return (
    <div className="studio leads">
      <aside>
        <Link href="/studio">Studio</Link>
        <small>Workspace</small>
        <Link href="/studio/leads" aria-current="page">
          Leads
        </Link>
      </aside>
      <main>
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
          <Select
            label="Views"
            multiple={false}
            summary="Views"
            value={[]}
            options={(data?.views ?? []).map((v) => ({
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
          <Select
            label="Page size"
            options={sizeOptions}
            value={[size]}
            onChange={([v]) => set({ size: v === "25" ? null : v })}
          />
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
          {count > 0 ? (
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
                : "Add leads from the Studio, then they appear here."}
            </span>
            {active && (
              <button type="button" onClick={clear}>
                Clear filters
              </button>
            )}
          </div>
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
                  <th scope="col">Stage</th>
                  <th scope="col">Website</th>
                  <th scope="col" className="lv-num">
                    Score
                  </th>
                  <th scope="col">Contact</th>
                  <th scope="col">Activity</th>
                  <th scope="col">Next action</th>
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
                          <span className="lv-name">{r.name}</span>
                          <span className="lv-meta">
                            {[r.industry, r.city].filter(Boolean).join(" · ") ||
                              "—"}
                          </span>
                        </th>
                        <td>
                          <span className="lv-stage">{r.stage}</span>
                          {r.suppressed ? (
                            <span className="lv-flag">Suppressed</span>
                          ) : null}
                        </td>
                        <td>{r.state}</td>
                        <td className="lv-num">{r.score}</td>
                        <td className="lv-contact">
                          {r.email || r.phone || "—"}
                        </td>
                        <td>{day(r.last_activity)}</td>
                        <td>{day(r.next_action_at)}</td>
                      </tr>
                    ) : (
                      <tr key={i} className="lv-skeleton" aria-hidden="true">
                        <td colSpan={8}>
                          <span />
                        </td>
                      </tr>
                    ),
                )}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > 0 && (
          <nav className="lv-pages" aria-label="Pagination">
            <button
              type="button"
              disabled={data.page <= 1}
              onClick={() =>
                set(
                  { page: data.page > 2 ? String(data.page - 1) : null },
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
              disabled={data.page >= data.pages}
              onClick={() => set({ page: String(data.page + 1) }, true)}
            >
              Next
            </button>
          </nav>
        )}
      </main>
    </div>
  );
}
