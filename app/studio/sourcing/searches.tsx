"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Info, Pause, Pencil, Play, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Empty, FormSelect } from "../ui";
import { act, load, type SearchesData } from "./api";

type Search = SearchesData["searches"][number];
const cadence = [
  { value: "1", label: "Every day" },
  { value: "7", label: "Every week" },
  { value: "14", label: "Every 2 weeks" },
  { value: "30", label: "Every month" },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");
const every = (n: number) => cadence.find((c) => c.value === String(n))?.label.toLowerCase() ?? `every ${n} days`;

export function Searches() {
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<SearchesData>();
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<Search | "new">();
  const [busy, setBusy] = useState("");
  const reload = useCallback(
    () =>
      load<SearchesData>("searches")
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load saved searches")),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const call = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    try {
      const r = await act<{ message: string }>(body);
      toast(r.message);
      window.dispatchEvent(new Event("studio:changed"));
      await reload();
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
      return false;
    } finally {
      setBusy("");
    }
  };
  const cost = data?.cost;
  const runNow = async (s: Search) => {
    const paid = cost?.paid;
    const ok = await ask.confirm({
      title: `Run “${s.name}” now?`,
      body: paid ? (
        <>
          This uses <strong>{cost!.requests} {cost!.label} request</strong> (billed by Google beyond the free allowance).{" "}
          {cost!.remaining !== null ? `${cost!.remaining} of ${cost!.cap} requests remain this month.` : ""} New businesses go to the review queue, not to your leads.
        </>
      ) : (
        <>
          This run uses the free {cost?.label ?? "mock"} source: no request is billed. New businesses go to the review queue.
        </>
      ),
      confirm: paid ? "Run and use 1 request" : "Run now",
      tone: "primary",
    });
    if (ok) await call("run" + s.id, { op: "searchRun", id: s.id, confirm: true });
  };
  const remove = async (s: Search) => {
    if (await ask.confirm({ title: `Delete “${s.name}”?`, body: "Businesses it already found stay in the review queue.", confirm: "Delete search", tone: "danger" }))
      await call("del" + s.id, { op: "searchDelete", id: s.id });
  };
  const save = async (e: FormEvent<HTMLFormElement>, id?: string) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ok = await call("save", {
      op: "searchSave",
      id,
      name: f.get("name"),
      industry: f.get("industry"),
      city: f.get("city"),
      rating: f.get("rating"),
      reviews: f.get("reviews"),
      missing: f.get("missing") === "on",
      intervalDays: f.get("intervalDays"),
      active: id ? edit !== "new" && (edit as Search).active : true,
    });
    if (ok) setEdit(undefined);
  };

  return (
    <section aria-labelledby="sr-searches-title">
      <h2 id="sr-searches-title" className="sr-h" tabIndex={-1}>
        Saved searches
      </h2>
      <div className="mg-banner" data-tone={cost?.paid ? "warn" : undefined}>
        {cost?.paid ? <TriangleAlert size={16} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}
        <span>
          Source: <strong>{cost?.label ?? "…"}</strong>.{" "}
          {cost?.paid
            ? `Each run costs 1 Places request${cost.remaining !== null ? `; ${cost.remaining} of ${cost.cap} remain this month` : ""}. Scheduled runs keep ${data?.settings.reserve ?? 100} requests in reserve.`
            : "Fixtures only: no network, nothing billed."}{" "}
          Scheduled runs happen while <code>npm run studio:sourcing</code> is running on your server; they only fill the review queue.
        </span>
      </div>
      {data && (
        <form
          className="mg-bar sr-auto"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void call("auto", { op: "searchSettings", scheduled: f.get("scheduled") === "on", reserve: Number(f.get("reserve")) });
          }}
        >
          <label className="sr-check">
            <input type="checkbox" name="scheduled" defaultChecked={data.settings.scheduled} key={String(data.settings.scheduled)} />
            Run saved searches automatically
          </label>
          <label>
            Keep this many Places requests unused each month
            <input type="number" name="reserve" min={0} max={100000} defaultValue={data.settings.reserve} key={data.settings.reserve} />
          </label>
          <button disabled={busy === "auto"}>Save</button>
        </form>
      )}
      <div className="mg-bar">
        <button type="button" className="primary" onClick={() => setEdit("new")}>
          <Plus size={15} aria-hidden="true" /> New saved search
        </button>
      </div>
      {edit && (
        <form className="mg-form sr-edit" aria-label={edit === "new" ? "New saved search" : "Edit saved search"} onSubmit={(e) => void save(e, edit === "new" ? undefined : edit.id)} key={edit === "new" ? "new" : edit.id}>
          <div className="mg-row">
            <label>
              Name
              <input name="name" required maxLength={80} defaultValue={edit === "new" ? "" : edit.name} placeholder="Leeds dentists" autoFocus />
            </label>
            <FormSelect name="intervalDays" label="Repeat" items={cadence} value={edit === "new" ? "7" : String(edit.intervalDays)} />
          </div>
          <div className="mg-row">
            <label>
              Industry
              <input name="industry" required maxLength={80} defaultValue={edit === "new" ? "" : edit.industry} placeholder="Dental clinics" />
            </label>
            <label>
              City and country
              <input name="city" required maxLength={120} defaultValue={edit === "new" ? "" : edit.city} placeholder="Leeds, UK" />
            </label>
          </div>
          <div className="mg-row">
            <label>
              Minimum rating
              <input name="rating" type="number" min={0} max={5} step="0.1" defaultValue={edit === "new" ? 4 : edit.rating} />
            </label>
            <label>
              Minimum reviews
              <input name="reviews" type="number" min={0} defaultValue={edit === "new" ? 30 : edit.reviews} />
            </label>
          </div>
          <label className="sr-check">
            <input type="checkbox" name="missing" defaultChecked={edit !== "new" && edit.missing} />
            Only businesses without a listed website
          </label>
          <div className="mg-actions">
            <button className="primary" disabled={busy === "save"}>
              Save search
            </button>
            <button type="button" onClick={() => setEdit(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load saved searches</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="mg-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      ) : data.searches.length === 0 ? (
        <Empty title="No saved searches yet">Save an industry and city and Studio looks for new businesses on your schedule. They land in the review queue.</Empty>
      ) : (
        <ul className="mg-list">
          {data.searches.map((s) => (
            <li key={s.id} className="mg-card">
              <div className="mg-head">
                <strong className="mg-name">{s.name}</strong>
                <span className="mg-to">
                  {s.industry} in {s.city}
                </span>
                <span className="mg-status" data-status={s.active ? "scheduled" : "draft"}>
                  {s.active ? `Runs ${every(s.intervalDays)}` : "Paused"}
                </span>
                <span className="sr-actions">
                  <button type="button" disabled={!!busy} aria-label={`Run ${s.name} now`} onClick={() => void runNow(s)}>
                    <Play size={14} aria-hidden="true" /> Run now
                  </button>
                  <button type="button" disabled={!!busy} aria-label={`${s.active ? "Pause" : "Resume"} ${s.name}`} onClick={() => void call("pause" + s.id, { op: "searchSave", ...s, active: !s.active, missing: s.missing, intervalDays: s.intervalDays })}>
                    {s.active ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />} {s.active ? "Pause" : "Resume"}
                  </button>
                  <button type="button" aria-label={`Edit ${s.name}`} onClick={() => setEdit(s)}>
                    <Pencil size={14} aria-hidden="true" /> Edit
                  </button>
                  <button type="button" className="mg-danger" disabled={!!busy} aria-label={`Delete ${s.name}`} onClick={() => void remove(s)}>
                    <Trash2 size={14} aria-hidden="true" /> Delete
                  </button>
                </span>
              </div>
              <p className="sr-note">
                {s.rating ? `${s.rating}★+ · ` : ""}
                {s.reviews}+ reviews{s.missing ? " · no website listed" : ""} · last run {when(s.lastRunAt)}
                {s.lastStatus && <> · {s.lastStatus}</>} · {s.active ? `next ${when(s.nextRunAt)}` : "not scheduled"}
              </p>
              {s.runs.length > 0 && (
                <details className="sr-details">
                  <summary>Recent runs</summary>
                  <ul>
                    {s.runs.map((r, i) => (
                      <li key={i}>
                        {when(r.ts)} — {r.status}
                        {r.status === "ok" ? `: ${r.added} new, ${r.skipped} already known, ${r.found} found` : r.detail ? `: ${r.detail}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
