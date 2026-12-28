"use client";
import Link from "next/link";
import type { ReadonlyURLSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Inbox, Plus, RotateCcw, Search, X } from "lucide-react";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Empty } from "../ui";
import { act, load, safeHref, type ReviewData } from "./api";

const statuses = [
  { key: "pending", label: "To review" },
  { key: "added", label: "Added" },
  { key: "rejected", label: "Rejected" },
] as const;

type Go = (patch: Record<string, string>) => void;

export function Review({ params, go }: { params: ReadonlyURLSearchParams; go: Go }) {
  const toast = useToast();
  const ask = useAsk();
  const status = statuses.find((s) => s.key === params.get("status"))?.key ?? "pending";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const q = params.get("q") ?? "";
  const [data, setData] = useState<ReviewData>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [text, setText] = useState(q);
  const [tick, setTick] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const key = `${status}|${page}|${q}|${tick}`;

  useEffect(() => {
    const ctl = new AbortController();
    load<ReviewData>("review", { status, page, q }, ctl.signal)
      .then((d) => {
        setData(d);
        setError("");
        setPicked(new Set());
      })
      .catch((e) => !ctl.signal.aborted && setError(e instanceof Error ? e.message : "Could not load the review queue"));
    return () => ctl.abort();
    // key already covers status, page, q and the reload counter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // the search box updates the URL after a short pause, so typing is never interrupted by a reload
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => go({ q: text.trim() }), 300);
    return () => clearTimeout(t);
  }, [text, q, go]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const rows = data?.rows ?? [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const ids = picked.size ? [...picked] : [];
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));

  const run = async (op: "approve" | "reject" | "restore", list: string[], undo?: boolean) => {
    setBusy(true);
    try {
      const r = await act<{ message: string; skipped?: { name: string; reason: string }[] }>({ op, ids: list });
      toast(r.message, op === "reject" && undo !== false ? { action: { label: "Undo", run: () => void run("restore", list, false) } } : undefined);
      if (r.skipped?.length) toast(`${r.skipped.length} skipped: ${r.skipped[0].reason}`, { tone: "error" });
      window.dispatchEvent(new Event("studio:changed"));
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const add = async (list: string[], label: string) => {
    const n = list.length;
    const ok = await ask.confirm({
      title: `Add ${n} ${n === 1 ? "business" : "businesses"} to your leads?`,
      body: (
        <>
          {label}. They start in the <strong>New</strong> stage. Nothing is sent to them. Any that became duplicates in the meantime are skipped.
        </>
      ),
      confirm: `Add ${n}`,
      tone: "primary",
    });
    if (ok) await run("approve", list);
  };
  const reject = async (list: string[]) => {
    const ok = await ask.confirm({
      title: `Reject ${list.length} ${list.length === 1 ? "suggestion" : "suggestions"}?`,
      body: "They are kept in the Rejected tab so future searches do not suggest them again. You can restore them.",
      confirm: `Reject ${list.length}`,
      tone: "danger",
    });
    if (ok) await run("reject", list);
  };

  return (
    <section aria-labelledby="sr-review-title" aria-busy={!data && !error}>
      <h2 id="sr-review-title" ref={heading} tabIndex={-1} className="sr-h">
        Review queue
      </h2>
      <div className="mg-tabs" role="group" aria-label="Queue state">
        {statuses.map((s) => (
          <button key={s.key} type="button" aria-pressed={status === s.key} onClick={() => go({ status: s.key === "pending" ? "" : s.key })}>
            {s.label} {data && <em>{data.counts[s.key]}</em>}
          </button>
        ))}
      </div>
      <div className="mg-bar">
        <label className="sr-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={text} placeholder="Search name, city, email…" aria-label="Search suggestions" onChange={(e) => setText(e.target.value)} />
        </label>
        {status === "pending" && rows.length > 0 && (
          <label className="sr-all">
            <input
              type="checkbox"
              checked={allOnPage}
              onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
            />
            Select this page ({rows.length})
          </label>
        )}
        {ids.length > 0 && (
          <div className="sr-bulk" role="group" aria-label={`${ids.length} selected`}>
            <strong>{ids.length} selected</strong>
            <button type="button" className="primary" disabled={busy} onClick={() => void add(ids, "The selected businesses")}>
              <Plus size={15} aria-hidden="true" /> Add {ids.length} to leads
            </button>
            <button type="button" disabled={busy} onClick={() => void reject(ids)}>
              <X size={15} aria-hidden="true" /> Reject {ids.length}
            </button>
          </div>
        )}
      </div>

      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load the review queue</strong>
          <span>{error}</span>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="mg-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : rows.length === 0 ? (
        <Empty icon={<Inbox size={22} aria-hidden="true" />} title={q ? "Nothing matches that search" : status === "pending" ? "The review queue is empty" : "Nothing here yet"}>
          {status === "pending" && !q ? (
            <>
              Import a CSV or Google Sheet, or run a saved search. Everything found waits here until you approve it.{" "}
              <button type="button" className="sr-link" onClick={() => go({ tab: "import" })}>
                Import a file
              </button>
            </>
          ) : (
            "Try another status or clear the search."
          )}
        </Empty>
      ) : (
        <ul className="mg-list sr-list" aria-label={`${statuses.find((s) => s.key === status)!.label}, page ${data.page} of ${pages}`}>
          {rows.map((c) => {
            const p = c.profile;
            const site = safeHref(p.website);
            return (
              <li key={c.id} className="mg-card sr-card" data-selected={picked.has(c.id)}>
                <div className="mg-head">
                  {status === "pending" && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${p.name}`}
                      checked={picked.has(c.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        setPicked(next);
                      }}
                    />
                  )}
                  <strong className="mg-name">{p.name}</strong>
                  <span className="mg-to">{[p.industry, p.city].filter(Boolean).join(" · ")}</span>
                  <span className="mg-chip">{c.source || "Import"}</span>
                  {p.rating > 0 && (
                    <span className="mg-chip">
                      {p.rating}★ · {p.reviews}
                    </span>
                  )}
                  <span className="sr-actions">
                    {status === "pending" && (
                      <>
                        <button type="button" className="primary" disabled={busy} aria-label={`Add ${p.name} to leads`} onClick={() => void add([c.id], p.name)}>
                          <Plus size={15} aria-hidden="true" /> Add
                        </button>
                        <button type="button" disabled={busy} aria-label={`Reject ${p.name}`} onClick={() => void reject([c.id])}>
                          <X size={15} aria-hidden="true" /> Reject
                        </button>
                      </>
                    )}
                    {status === "rejected" && (
                      <button type="button" disabled={busy} aria-label={`Restore ${p.name} to the queue`} onClick={() => void run("restore", [c.id], false)}>
                        <RotateCcw size={15} aria-hidden="true" /> Restore
                      </button>
                    )}
                    {status === "added" && c.leadId && (
                      <Link href={"/studio/leads/" + c.leadId} aria-label={`Open lead ${p.name}`}>
                        Open lead
                      </Link>
                    )}
                  </span>
                </div>
                <dl className="sr-facts">
                  {p.email && (
                    <div>
                      <dt>Email</dt>
                      <dd>{p.email}</dd>
                    </div>
                  )}
                  {p.phone && (
                    <div>
                      <dt>Phone</dt>
                      <dd>{p.phone}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Website</dt>
                    <dd>
                      {site ? (
                        <a href={site} target="_blank" rel="noreferrer noopener">
                          {site.replace(/^https?:\/\//, "")}
                        </a>
                      ) : (
                        "None listed"
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Found</dt>
                    <dd>{new Date(c.createdAt).toLocaleDateString()}</dd>
                  </div>
                </dl>
                {c.note && <p className="sr-note">{c.note}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {data && pages > 1 && (
        <div className="mg-pager">
          <button type="button" disabled={page <= 1} onClick={() => go({ page: String(page - 1) })}>
            Previous
          </button>
          <span>
            Page {data.page} of {pages} · {data.total} total
          </span>
          <button type="button" disabled={page >= pages} onClick={() => go({ page: String(page + 1) })}>
            Next
          </button>
        </div>
      )}
    </section>
  );
}
