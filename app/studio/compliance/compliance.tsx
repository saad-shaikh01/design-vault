"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { FormSelect } from "../ui";
import { PageHead } from "../ui";
import type { complianceState, leadView } from "../../../lib/studio/compliance/api";
import type { Rule } from "../../../lib/studio/compliance/settings";
import "../analytics/analytics.css";
import "./compliance.css";

type State = ReturnType<typeof complianceState>;
type LeadData = ReturnType<typeof leadView>;
type Hit = { id: string; name: string; city: string; stage: string };
const api = "/api/studio/compliance";
const zones = ["UTC", "Europe/London", "Europe/Berlin", "Europe/Paris", "America/New_York", "America/Chicago", "America/Los_Angeles", "Asia/Dubai", "Asia/Karachi", "Asia/Kolkata", "Asia/Singapore", "Australia/Sydney"];
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const size = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function Compliance() {
  const toast = useToast();
  const ask = useAsk();
  const initial = useSearchParams().get("lead") ?? "";
  const [state, setState] = useState<State>();
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [lead, setLead] = useState<{ id: string; name: string }>();
  const [data, setData] = useState<LeadData>();
  const [rules, setRules] = useState<Rule[]>([]);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const apply = useCallback((s: State) => {
    setState(s);
    setRules(s.settings.rules);
  }, []);
  const load = useCallback(
    () =>
      fetch(api, { cache: "no-store" })
        .then((r) => readJson<State>(r))
        .then(apply)
        .catch(() => toast("Could not load compliance data", { tone: "error" })),
    [apply, toast],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const open = useCallback(
    async (id: string, name = "") => {
      try {
        const d = await readJson<LeadData>(await fetch(`${api}?lead=${encodeURIComponent(id)}`, { cache: "no-store" }));
        setData(d);
        setLead({ id, name: name || d.exportPreview.name });
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not open the lead", { tone: "error" });
      }
    },
    [toast],
  );
  useEffect(() => {
    if (!initial) return;
    let live = true;
    fetch(`${api}?lead=${encodeURIComponent(initial)}`, { cache: "no-store" })
      .then((r) => readJson<LeadData>(r))
      .then((d) => {
        if (!live) return;
        setData(d);
        setLead({ id: initial, name: d.exportPreview.name });
      })
      .catch(() => live && toast("Could not open the lead", { tone: "error" }));
    return () => {
      live = false;
    };
  }, [initial, toast]);

  function search(v: string) {
    setQ(v);
    clearTimeout(searchTimer.current);
    if (v.trim().length < 2) return setHits([]);
    searchTimer.current = setTimeout(() => {
      fetch(`${api}?q=${encodeURIComponent(v)}`, { cache: "no-store" })
        .then((r) => readJson<{ results: Hit[] }>(r))
        .then((r) => setHits(r.results))
        .catch(() => setHits([]));
    }, 200);
  }
  async function run<T extends Record<string, unknown>>(name: string, body: Record<string, unknown>, quiet = false) {
    setBusy(name);
    try {
      const r = await post<State & { message: string } & T>(api, body);
      apply(r);
      if (r.message && !quiet) toast(r.message);
      return r;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }

  async function saveConsent(form: HTMLFormElement) {
    if (!lead) return;
    const f = new FormData(form);
    const r = await run("consent", {
      op: "consent",
      leadId: lead.id,
      consent: { source: f.get("source"), basis: f.get("basis"), basisNote: f.get("basisNote"), jurisdiction: f.get("jurisdiction"), collectedAt: f.get("collectedAt") },
    });
    if (r) await open(lead.id, lead.name);
  }
  async function exportLead() {
    if (!lead) return;
    const pv = data!.exportPreview;
    const ok = await ask.confirm({
      title: "Export everything about this lead?",
      body: (
        <>
          <p>
            A file with {pv.tables.reduce((a, t) => a + t.rows, 0)} rows ({pv.tables.map((t) => `${t.table} ${t.rows}`).join(", ") || "no linked rows"}) and {pv.files.count} file(s) is saved on this server in{" "}
            <span className="mg-mono">{pv.destination}</span>. It is never uploaded and contains personal data.
          </p>
        </>
      ),
      confirm: "Save export",
      tone: "primary",
    });
    if (!ok) return;
    const r = await run("export", { op: "export", leadId: lead.id, confirm: true });
    if (r) await open(lead.id, lead.name);
  }
  async function eraseLead() {
    if (!lead) return;
    const pv = data!.erasePreview;
    const typed = await ask.prompt({
      title: `Erase ${lead.name}?`,
      tone: "danger",
      confirm: "Erase permanently",
      body: (
        <>
          <p>
            This deletes {pv.total} rows: {pv.counts.map((c) => `${c.table} ${c.rows}`).join(", ")}. It cannot be undone.
          </p>
          <p>Kept: {pv.keeps[0]}</p>
          <p>{pv.backups.note}</p>
        </>
      ),
      input: { label: "Type ERASE to confirm", placeholder: "ERASE", max: 10 },
    });
    if (typed === null) return;
    if (typed.trim() !== "ERASE") return toast("Nothing erased: the word did not match", { tone: "error" });
    const r = await run("erase", { op: "erase", leadId: lead.id, confirm: true, token: pv.token });
    if (r) {
      setLead(undefined);
      setData(undefined);
      setHits([]);
      setQ("");
      window.dispatchEvent(new Event("studio:changed"));
    }
  }
  async function saveSettings(form: HTMLFormElement) {
    const f = new FormData(form);
    await run("settings", {
      op: "settings",
      settings: {
        rules,
        defaultFooter: f.get("defaultFooter"),
        retentionDays: f.get("retentionDays"),
        requireChecklist: f.get("requireChecklist") === "on",
        defaultBasis: f.get("defaultBasis"),
        defaultJurisdiction: f.get("defaultJurisdiction"),
      },
    });
  }
  async function retention(confirm: boolean) {
    if (!state) return;
    if (!confirm) return void (await run("retention-preview", { op: "retention" }, true));
    const plan = state.retention;
    const ok = await ask.confirm({
      title: `Delete ${plan.candidates.length} lost lead${plan.candidates.length === 1 ? "" : "s"}?`,
      body: <p>These leads (lost, no activity for {plan.days} days, no open task) are erased like a data request, including a hashed do-not-contact key. This cannot be undone.</p>,
      confirm: "Delete them",
      tone: "danger",
    });
    if (ok) await run("retention", { op: "retention", confirm: true, token: plan.token });
  }
  const setRule = (i: number, patch: Partial<Rule>) => setRules((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  if (!state) return <div className="st-page"><PageHead title="Compliance" sub="Consent records, data requests, quiet hours and retention." /><p>Loading…</p></div>;
  const s = state.settings;
  return (
    <div className="st-page">
      <PageHead title="Compliance" sub="Consent records, data requests, quiet hours and retention. Everything here is your own configuration and record keeping." />
      <div className="mg-banner" data-tone="warn" role="note">
        <TriangleAlert aria-hidden="true" />
        <div>
          <strong>Not legal advice.</strong>
          <p>{state.disclaimer}</p>
        </div>
      </div>

      <section className="mg-section" aria-labelledby="cp-lead">
        <h2 id="cp-lead">Data requests for one lead</h2>
        <p>Find a lead to record where their details came from, export everything held about them, or erase them. Both actions show a preview first and are written to the audit log (without personal data).</p>
        <div className="cp-search mg-form">
          <label>
            Find a lead by name, city or email
            <input value={q} onChange={(e) => search(e.target.value)} placeholder="Start typing…" autoComplete="off" />
          </label>
        </div>
        {hits.length > 0 && (
          <ul className="cp-results" aria-label="Matching leads">
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" aria-current={lead?.id === h.id} onClick={() => void open(h.id, h.name)}>
                  <span>{h.name}</span>
                  <span className="st-sub">{[h.city, h.stage].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {lead && data && (
          <div className="cp-card" role="group" aria-label={`Data rights for ${lead.name}`}>
            <h3>{lead.name}</h3>
            <form
              className="mg-form"
              key={data.consent.updatedAt + lead.id}
              onSubmit={(e) => {
                e.preventDefault();
                void saveConsent(e.currentTarget);
              }}
            >
              <label>
                Where did the contact details come from?
                <input name="source" defaultValue={data.consent.source} maxLength={300} />
              </label>
              <div className="mg-row">
                <label>
                  Lawful basis (your note)
                  <input name="basis" defaultValue={data.consent.basis} maxLength={200} placeholder="For example: legitimate interest, consent" />
                </label>
                <label>
                  Jurisdiction
                  <input name="jurisdiction" defaultValue={data.consent.jurisdiction} maxLength={120} />
                </label>
                <label>
                  Collected on
                  <input name="collectedAt" type="date" defaultValue={data.consent.collectedAt.slice(0, 10)} />
                </label>
              </div>
              <label>
                Basis note
                <textarea name="basisNote" defaultValue={data.consent.basisNote} maxLength={1000} style={{ minHeight: "4em" }} />
              </label>
              <div className="mg-actions">
                <button className="primary" disabled={!!busy}>
                  {data.consent.recorded ? "Update record" : "Save record"}
                </button>
              </div>
            </form>
            {data.history.length > 0 && (
              <div>
                <strong>Consent and opt-out history</strong>
                <ul className="cp-hist">
                  {data.history.slice(0, 8).map((h, i) => (
                    <li key={i}>
                      {when(h.ts)} · {h.event}
                      {h.detail ? ` · ${h.detail}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <strong>Data held</strong>
              <ul className="cp-counts" aria-label="Rows held per table">
                {data.erasePreview.counts.map((c) => (
                  <li key={c.table}>
                    {c.table} {c.rows}
                  </li>
                ))}
              </ul>
            </div>
            <div className="an-actions">
              <button type="button" disabled={!!busy} onClick={() => void exportLead()}>
                Export everything…
              </button>
              <button type="button" className="cp-danger" disabled={!!busy} onClick={() => void eraseLead()}>
                Erase this lead…
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="mg-section" aria-labelledby="cp-exports">
        <h2 id="cp-exports">Export files</h2>
        <p>Files stay in a private folder on this server. Delete them once they have been handed over.</p>
        {state.exports.length ? (
          <div className="an-table-wrap">
            <table className="mg-table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Size</th>
                  <th>Created</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.exports.map((x) => (
                  <tr key={x.name}>
                    <td className="mg-mono">{x.name}</td>
                    <td>{size(x.bytes)}</td>
                    <td>{when(x.createdAt)}</td>
                    <td>
                      <div className="an-actions">
                        <a href={`${api}?download=${encodeURIComponent(x.name)}`} download aria-label={`Download ${x.name}`}>
                          Download
                        </a>
                        <button
                          type="button"
                          aria-label={`Delete ${x.name}`}
                          disabled={!!busy}
                          onClick={async () => {
                            if (await ask.confirm({ title: "Delete this export file?", confirm: "Delete", tone: "danger" })) await run("delete-export", { op: "delete-export", name: x.name });
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="dq-empty">No export files.</p>
        )}
      </section>

      <section className="mg-section" aria-labelledby="cp-dnc">
        <h2 id="cp-dnc">Do-not-contact and erased people</h2>
        <p>
          {state.dnc.listed} do-not-contact entries and {state.tombstones} hashed erasure keys are checked whenever leads are imported, discovered or added, and before every send.{" "}
          {state.dnc.matching ? `${state.dnc.matching} existing lead(s) currently match the list and cannot be messaged.` : "No existing lead matches the list."} Import a CSV of emails, phones or domains under{" "}
          <a href="/studio/settings">Settings → Suppression list import</a>.
        </p>
        <div className="an-actions">
          <button type="button" disabled={!!busy} onClick={() => void run("reapply", { op: "reapply" })}>
            Check erasure ledger (preview)
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={async () => {
              if (await ask.confirm({ title: "Re-apply erasures?", body: <p>Erases again anyone in the erasure ledger who is present in the database, for example after restoring an older backup.</p>, confirm: "Re-apply", tone: "danger" })) await run("reapply", { op: "reapply", confirm: true });
            }}
          >
            Re-apply erasures…
          </button>
        </div>
      </section>

      <section className="mg-section" aria-labelledby="cp-rules">
        <h2 id="cp-rules">Quiet hours, footers and retention</h2>
        <p>Rules match a lead by the start of their phone number. Quiet hours hold messages until the lead&apos;s local time is outside them. The footer line is added to emails to matching leads. You decide the values; the examples are placeholders, not advice.</p>
        <form
          className="mg-form"
          onSubmit={(e) => {
            e.preventDefault();
            void saveSettings(e.currentTarget);
          }}
        >
          {rules.map((r, i) => (
            <div className="cp-rule" key={r.id} role="group" aria-label={`Rule ${r.label}`}>
              <div className="mg-row">
                <label>
                  Name
                  <input value={r.label} maxLength={80} onChange={(e) => setRule(i, { label: e.target.value })} required />
                </label>
                <label>
                  Phone code
                  <input value={r.dial} inputMode="numeric" maxLength={4} onChange={(e) => setRule(i, { dial: e.target.value.replace(/\D/g, "") })} required placeholder="44" />
                </label>
                <FormSelect name={`tz-${r.id}`} label="Lead time zone" items={[...new Set([r.timezone, ...zones])]} value={r.timezone} onChange={(v) => setRule(i, { timezone: v })} />
              </div>
              <div className="mg-row">
                <label>
                  Quiet from (hour)
                  <input type="number" min={0} max={23} value={r.quietStart} onChange={(e) => setRule(i, { quietStart: Number(e.target.value) })} />
                </label>
                <label>
                  Quiet until (hour)
                  <input type="number" min={0} max={23} value={r.quietEnd} onChange={(e) => setRule(i, { quietEnd: Number(e.target.value) })} />
                </label>
              </div>
              <label>
                Email footer line
                <textarea value={r.footer} maxLength={400} onChange={(e) => setRule(i, { footer: e.target.value })} style={{ minHeight: "3.5em" }} />
              </label>
              <label>
                Your note about the local rules
                <input value={r.note} maxLength={400} onChange={(e) => setRule(i, { note: e.target.value })} />
              </label>
              <div className="mg-actions">
                <button type="button" aria-label={`Remove rule ${r.label}`} onClick={() => setRules((x) => x.filter((_, j) => j !== i))}>
                  Remove rule
                </button>
              </div>
            </div>
          ))}
          <div className="an-actions">
            <button type="button" onClick={() => setRules((x) => [...x, { id: crypto.randomUUID().slice(0, 8), label: "New rule", dial: "", timezone: "UTC", quietStart: 20, quietEnd: 8, footer: "", note: "" }])}>
              Add a rule
            </button>
            {state.examples.map((ex) => (
              <button type="button" key={ex.label} onClick={() => setRules((x) => [...x, { ...ex, id: crypto.randomUUID().slice(0, 8) }])}>
                {ex.label}
              </button>
            ))}
          </div>
          <label>
            Default email footer line (leads without a matching rule)
            <textarea name="defaultFooter" defaultValue={s.defaultFooter} maxLength={400} style={{ minHeight: "3.5em" }} />
          </label>
          <div className="mg-row">
            <label>
              Usual lawful basis (default for new records)
              <input name="defaultBasis" defaultValue={s.defaultBasis} maxLength={200} />
            </label>
            <label>
              Usual jurisdiction
              <input name="defaultJurisdiction" defaultValue={s.defaultJurisdiction} maxLength={120} />
            </label>
            <label>
              Delete lost leads after (days, 0 = never)
              <input name="retentionDays" type="number" min={0} max={3650} defaultValue={s.retentionDays} />
            </label>
          </div>
          <label className="mg-check">
            <input name="requireChecklist" type="checkbox" defaultChecked={s.requireChecklist} />
            Ask me to confirm a checklist before the first batch of each new sequence is approved
          </label>
          <div className="mg-actions">
            <button className="primary" disabled={!!busy}>
              Save compliance settings
            </button>
          </div>
        </form>
      </section>

      <section className="mg-section" aria-labelledby="cp-ret">
        <h2 id="cp-ret">Retention preview</h2>
        <p>
          {state.retention.enabled
            ? `Lost leads with no activity for ${state.retention.days} days and no open task are listed here. Nothing is deleted until you confirm.`
            : "Retention is off. Set a number of days above to list lost leads for deletion."}
        </p>
        {state.retention.enabled && (
          <>
            <p aria-live="polite">
              {state.retention.candidates.length} lead(s) would be deleted{state.retention.skippedOpenTasks ? `; ${state.retention.skippedOpenTasks} kept because of an open task` : ""}.
            </p>
            {state.retention.candidates.length > 0 && (
              <ul className="cp-hist">
                {state.retention.candidates.slice(0, 10).map((c) => (
                  <li key={c.id}>
                    {c.name} · {c.ageDays} days
                  </li>
                ))}
              </ul>
            )}
            <div className="an-actions">
              <button type="button" disabled={!!busy} onClick={() => void retention(false)}>
                Refresh preview
              </button>
              <button type="button" className="cp-danger" disabled={!!busy || !state.retention.candidates.length} onClick={() => void retention(true)}>
                Delete these leads…
              </button>
            </div>
            <p className="st-sub">Also available as a command: npm run studio:compliance -- retention (dry run unless --confirm).</p>
          </>
        )}
      </section>

      <section className="mg-section" aria-labelledby="cp-audit">
        <h2 id="cp-audit">Audit log</h2>
        <p>Every export, erasure and retention run, with counts only. It never contains names, emails or phone numbers and cannot be edited.</p>
        {state.audit.length ? (
          <div className="an-table-wrap">
            <table className="mg-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Reference</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {state.audit.map((a) => (
                  <tr key={a.id}>
                    <td>{when(a.ts)}</td>
                    <td>{a.action}</td>
                    <td className="mg-mono">{a.lead_ref || "—"}</td>
                    <td className="mg-mono">{a.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="dq-empty">Nothing recorded yet.</p>
        )}
      </section>
    </div>
  );
}
