"use client";
import { ChecklistBody } from "../compliance/checklist-dialog";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Info, Pause, Play, Plus, RefreshCw, TriangleAlert, X } from "lucide-react";
import type { sequencesGet } from "../../../lib/studio/sequences/api";
import type { approvalPlan } from "../../../lib/studio/sequences/enroll";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Empty, FormSelect, PageHead } from "../ui";

type Data = ReturnType<typeof sequencesGet>;
type Seq = Data["sequences"][number];
type Draft = {
  id?: string;
  name: string;
  active: boolean;
  skipWeekends: boolean;
  steps: { channel: "email" | "whatsapp"; delay_days: number; template_id: string; condition: "no_reply" | "always" }[];
};
const api = "/api/studio/sequences";
const tabs = [
  { key: "", label: "Everyone" },
  { key: "waiting", label: "Waiting for approval" },
  { key: "active", label: "Running" },
  { key: "completed", label: "Finished" },
  { key: "stopped", label: "Stopped" },
];
const blank = (): Draft => ({
  name: "",
  active: true,
  skipWeekends: false,
  steps: [{ channel: "email", delay_days: 0, template_id: "default-email-first", condition: "no_reply" }],
});
const toDraft = (s: Seq): Draft => ({
  id: s.id,
  name: s.name,
  active: s.active,
  skipWeekends: s.skipWeekends,
  steps: s.steps.map(({ channel, delay_days, template_id, condition }) => ({ channel, delay_days, template_id, condition })),
});
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
};

export function Sequences() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const ask = useAsk();
  const asked = params.get("sequence") ?? "";
  const status = params.get("status") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState<Draft>();
  const [firstId, setFirstId] = useState("");
  // the sequence shown: the one in the URL, else the first one (no navigation, so it cannot race with "New sequence")
  const picked = asked || (fresh ? "" : firstId);
  const [edit, setEdit] = useState<{ id: string; sig: string; draft: Draft }>();
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const qs = new URLSearchParams({ ...(picked && { sequence: picked }), ...(status && { status }), page: String(page) }).toString();

  useEffect(() => {
    let live = true;
    fetch(`${api}?${qs}`, { cache: "no-store" })
      .then((r) => readJson<Data>(r))
      .then((d) => {
        if (!live) return;
        setData(d);
        setFirstId(d.sequences[0]?.id ?? "");
        setError("");
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load sequences"));
    return () => {
      live = false;
    };
  }, [qs, tick]);
  // the worker runs in another process: refresh its state now and then while the tab is visible
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && setTick((n) => n + 1), 20000);
    return () => clearInterval(t);
  }, []);
  const reload = () => setTick((n) => n + 1);
  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in patch)) next.delete("page");
    const s = next.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };

  const sequences = data?.sequences ?? [];
  const current = sequences.find((s) => s.id === picked);
  // the editor shows local edits until the server copy changes (a save or a refresh resets it)
  const base = current ? toDraft(current) : undefined;
  const sig = JSON.stringify(base ?? null);
  const draft: Draft | undefined = picked ? (edit && edit.id === picked && edit.sig === sig ? edit.draft : base) : fresh;

  const act = async <T,>(body: Record<string, unknown>, fallback: string) => {
    setBusy(true);
    try {
      const r = await post<Data & { message: string; id?: string }>(api, { ...body, ...(picked && { sequence: picked }) });
      setData(r);
      toast(r.message);
      window.dispatchEvent(new Event("studio:changed"));
      return r as unknown as T & { message: string; id?: string };
    } catch (e) {
      toast(e instanceof Error ? e.message : fallback, { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const worker = data?.worker;
  const mode = data?.messaging.mode;
  const locked = !!current && current.counts.pending + current.counts.active > 0;
  const update = (change: (d: Draft) => Draft) => {
    if (!draft) return;
    const next = change(draft);
    if (picked) setEdit({ id: picked, sig, draft: next });
    else setFresh(next);
  };
  const set = (patch: Partial<Draft>) => update((d) => ({ ...d, ...patch }));
  const setStep = (i: number, patch: Partial<Draft["steps"][number]>) =>
    update((d) => ({ ...d, steps: d.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) }));
  const templatesFor = (channel: string) => (data?.templates ?? []).filter((t) => t.channel === channel);

  async function save() {
    if (!draft) return;
    const r = await act<{ id: string }>({ op: "save", ...draft }, "Could not save");
    setEdit(undefined);
    if (r?.id && r.id !== picked) {
      setFresh(undefined);
      go({ sequence: r.id });
    }
  }
  async function approveBatch() {
    if (!current) return;
    setBusy(true);
    try {
      const plan = await post<ReturnType<typeof approvalPlan>>(api, { op: "plan", sequenceId: current.id });
      if (!plan.eligible) {
        toast(plan.items.length ? "None of the waiting leads can start: " + plan.items[0].problem : "No leads are waiting for approval", { tone: "error" });
        return;
      }
      const bad = plan.items.filter((i) => i.problem);
      const live = mode === "live";
      const ok = await ask.confirm({
        title: `Approve ${plan.eligible} ${plan.eligible === 1 ? "lead" : "leads"} for “${plan.sequence.name}”?`,
        confirm: "Approve and start",
        body: (
          <div className="mg-plan">
            <p>
              The clock starts now. Studio then schedules each step on its day and the worker sends the emails inside your send window and daily
              caps. WhatsApp steps become tasks you send yourself. {live ? "Email goes to your real provider." : "Email is in mock mode: nothing is delivered."}{" "}
              A reply, opt-out, suppression or a later stage stops a lead&apos;s sequence.
            </p>
            <strong>Steps</strong>
            <ul>
              {plan.steps.map((s, i) => (
                <li key={i}>
                  Day {s.day} · {s.channel === "email" ? "Email" : "WhatsApp"}
                </li>
              ))}
            </ul>
            <strong>Recipients</strong>
            <ul>
              {plan.items.slice(0, 12).map((i) => (
                <li key={i.leadId} className={i.problem ? "mg-problem" : undefined}>
                  {i.name}
                  {i.problem ? ` (${i.problem}, will be stopped)` : ""}
                </li>
              ))}
              {plan.items.length > 12 && <li>and {plan.items.length - 12} more</li>}
            </ul>
            <dl>
              {plan.caps
                .filter((c) => c.queued)
                .map((c) => (
                  <div key={c.channel}>
                    <dt>{c.channel === "email" ? "Email" : "WhatsApp"} on day 0</dt>
                    <dd className={c.used + c.queued > c.cap ? "mg-problem" : undefined}>
                      {c.queued} queued · {c.used} of {c.cap} sent today
                      {c.used + c.queued > c.cap ? " — over the cap, the excess waits until tomorrow" : ""}
                    </dd>
                  </div>
                ))}
            </dl>
            {bad.length > 0 && <p>{bad.length} lead(s) are no longer eligible and will be stopped instead.</p>}
          </div>
        ),
      });
      if (!ok) return;
      // P17: the first batch of each new sequence needs the owner's checklist when the setting is on
      let checklist: boolean[] | undefined;
      const gate = await fetch(`/api/studio/compliance?sequence=${encodeURIComponent(current.id)}`, { cache: "no-store" }).then((x) => x.json() as Promise<{ required?: boolean; items?: string[] }>);
      if (gate.required && gate.items) {
        const ticks = gate.items.map(() => false);
        for (;;) {
          const done = await ask.confirm({ title: "Pre-send checklist", confirm: "Confirm and approve", tone: "primary", body: <ChecklistBody items={gate.items} ticks={ticks} /> });
          if (!done) return;
          if (ticks.every(Boolean)) break;
          toast("Tick every item to continue", { tone: "error" });
        }
        checklist = ticks;
      }
      const r = await post<Data & { message: string }>(api, { op: "approve", sequenceId: current.id, sequence: current.id, ...(checklist && { checklist }) });
      setData(r);
      toast(r.message);
      window.dispatchEvent(new Event("studio:changed"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not approve", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!current) return;
    const ok = await ask.confirm({
      title: `Delete “${current.name}”?`,
      body: "Only sequences nobody has used can be deleted. Otherwise turn it off to keep the history.",
      confirm: "Delete sequence",
      tone: "danger",
    });
    if (!ok) return;
    const r = await act({ op: "delete", id: current.id }, "Could not delete");
    if (r) {
      setEdit(undefined);
      go({ sequence: "" });
    }
  }
  async function stopLead(leadId: string, name: string) {
    const ok = await ask.confirm({
      title: `Stop the sequence for ${name}?`,
      body: "Their unsent steps are cancelled. Messages already sent stay as they are.",
      confirm: "Stop sequence",
      tone: "danger",
    });
    if (ok) await act({ op: "stop", sequenceId: picked, leadId }, "Could not stop");
  }
  async function logReply(leadId: string, name: string) {
    const text = await ask.prompt({
      title: `Log a reply from ${name}`,
      body: "Stops their sequence and cancels unsent steps.",
      confirm: "Log reply",
      input: { label: "What did they say?", placeholder: "Short note", max: 300 },
    });
    if (text) await act({ op: "log-reply", leadId, channel: current?.steps[0]?.channel ?? "email", text }, "Could not log the reply");
  }

  const rows = data?.enrollments;
  const pages = rows ? Math.max(1, Math.ceil(rows.total / rows.size)) : 1;
  const problemList = data?.messaging.ready.email ?? [];

  return (
    <div className="st-page" aria-busy={!data && !error}>
      <PageHead title="Sequences" sub="Follow-ups that run themselves after you approve a batch. A reply, opt-out or a later stage stops them.">
        <button
          type="button"
          className="lv-button"
          onClick={() => {
            go({ sequence: "" });
            setFresh(blank());
            requestAnimationFrame(() => heading.current?.focus());
          }}
        >
          <Plus size={15} aria-hidden="true" /> New sequence
        </button>
      </PageHead>

      {worker && (
        <div className="mg-banner sq-worker" data-tone={worker.paused || !worker.running ? "warn" : "info"} role="status">
          {worker.paused || !worker.running ? <TriangleAlert size={16} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}
          <span>
            {worker.paused ? (
              <>
                <strong>Automatic sending is paused.</strong> Nothing is scheduled or sent until you resume.
              </>
            ) : worker.running ? (
              <>
                <strong>Worker running</strong> · last check {ago(worker.heartbeat)}.
              </>
            ) : (
              <>
                <strong>Worker is not running.</strong> Start it with <code>npm run studio:worker</code>, or press “Check due steps now”.
              </>
            )}{" "}
            {mode === "live" ? "Email is live: approved steps reach real people." : "Email is in mock mode: nothing is delivered to anyone."}
            {!worker.autoSend && " Auto-send is disabled on this server (STUDIO_WORKER_SEND=0): steps are scheduled only."}
            {problemList.length > 0 && (
              <>
                {" "}
                Emails wait until {problemList.join(" and ")} {problemList.length > 1 ? "are" : "is"} set in <Link href="/studio/settings">Settings</Link>.
              </>
            )}
          </span>
          <span className="sq-worker-actions">
            <button
              type="button"
              aria-pressed={worker.paused}
              disabled={busy}
              onClick={() => void act({ op: worker.paused ? "resume" : "pause" }, "Could not change")}
            >
              {worker.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
              {worker.paused ? "Resume automatic sending" : "Pause automatic sending"}
            </button>
            <button type="button" disabled={busy || worker.paused} onClick={() => void act({ op: "run" }, "Could not run")}>
              <RefreshCw size={14} aria-hidden="true" /> Check due steps now
            </button>
          </span>
        </div>
      )}

      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load sequences</strong>
          <span>{error}</span>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="mg-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      ) : (
        <div className="mg-split">
          <ul className="mg-tlist" aria-label="Sequences">
            {sequences.map((s) => (
              <li key={s.id}>
                <button type="button" aria-current={picked === s.id} onClick={() => go({ sequence: s.id, status: "" })}>
                  {s.name}
                  <small>
                    {s.steps.length} steps · {s.active ? "on" : "off"}
                    {s.counts.pending ? ` · ${s.counts.pending} waiting` : ""}
                    {s.counts.active ? ` · ${s.counts.active} running` : ""}
                  </small>
                </button>
              </li>
            ))}
            {!sequences.length && (
              <li>
                <Empty title="No sequences yet">Create one with “New sequence”.</Empty>
              </li>
            )}
          </ul>

          {draft ? (
            <div className="sq-main">
              <form
                key={draft.id ?? "new"}
                className="mg-form sq-form"
                aria-label="Sequence builder"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save();
                }}
              >
                <h2 ref={heading} tabIndex={-1} className="sq-title">
                  {draft.id ? "Edit sequence" : "New sequence"}
                </h2>
                <label>
                  Name
                  <input value={draft.name} maxLength={80} required onChange={(e) => set({ name: e.target.value })} />
                </label>
                {locked && (
                  <p className="mg-invalid sq-lock" role="note">
                    {current!.counts.pending + current!.counts.active} lead(s) are in this sequence, so its steps are locked. Stop them or let them
                    finish to change the steps. You can still rename it or switch it off.
                  </p>
                )}
                <ol className="sq-steps" aria-label="Steps">
                  {draft.steps.map((s, i) => (
                    <li key={i} className="sq-step">
                      <span className="sq-n" aria-hidden="true">
                        {i + 1}
                      </span>
                      <label className="sq-day">
                        <span>Day</span>
                        <input
                          type="number"
                          min={0}
                          max={90}
                          value={s.delay_days}
                          disabled={locked}
                          aria-label={`Step ${i + 1} day`}
                          onChange={(e) => setStep(i, { delay_days: Number(e.target.value) })}
                        />
                      </label>
                      <FormSelect
                        name={`step-${i}-channel`}
                        label={`Step ${i + 1} channel`}
                        disabled={locked}
                        items={[
                          { value: "email", label: "Email" },
                          { value: "whatsapp", label: "WhatsApp (assisted)" },
                        ]}
                        value={s.channel}
                        onChange={(v) => {
                          const channel = v as "email" | "whatsapp";
                          setStep(i, { channel, template_id: templatesFor(channel)[0]?.id ?? "" });
                        }}
                      />
                      <FormSelect
                        key={s.channel}
                        name={`step-${i}-template`}
                        label={`Step ${i + 1} template`}
                        disabled={locked}
                        items={templatesFor(s.channel).map((t) => ({ value: t.id, label: t.name }))}
                        value={s.template_id}
                        onChange={(v) => setStep(i, { template_id: v })}
                      />
                      <FormSelect
                        name={`step-${i}-condition`}
                        label={`Step ${i + 1} runs`}
                        disabled={locked}
                        items={[
                          { value: "no_reply", label: "Only if no reply" },
                          { value: "always", label: "Even after a reply" },
                        ]}
                        value={s.condition}
                        onChange={(v) => setStep(i, { condition: v as "no_reply" | "always" })}
                      />
                      <button
                        type="button"
                        className="sq-x"
                        aria-label={`Remove step ${i + 1}`}
                        disabled={locked || draft.steps.length === 1}
                        onClick={() => set({ steps: draft.steps.filter((_, k) => k !== i) })}
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ol>
                <div className="mg-actions">
                  <button
                    type="button"
                    disabled={locked || draft.steps.length >= 12}
                    onClick={() => {
                      const last = draft.steps[draft.steps.length - 1];
                      set({
                        steps: [
                          ...draft.steps,
                          { channel: "email", delay_days: Math.min(90, (last?.delay_days ?? 0) + 3), template_id: "default-email-followup", condition: "no_reply" },
                        ],
                      });
                    }}
                  >
                    <Plus size={14} aria-hidden="true" /> Add step
                  </button>
                </div>
                <label className="mg-check">
                  <input type="checkbox" checked={draft.skipWeekends} onChange={(e) => set({ skipWeekends: e.target.checked })} />
                  Move steps that fall on a weekend to Monday
                </label>
                <label className="mg-check">
                  <input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />
                  Sequence is on (new leads can be added)
                </label>
                <p className="sq-hint">
                  Days count from the moment you approve a batch. Emails respect your send window, daily caps and the suppression list; WhatsApp steps
                  are never sent automatically.
                </p>
                <div className="mg-actions">
                  <button className="primary" disabled={busy}>
                    {draft.id ? "Save sequence" : "Create sequence"}
                  </button>
                  {current && (
                    <>
                      <button type="button" disabled={busy} onClick={() => void act({ op: "duplicate", sequenceId: current.id }, "Could not copy")}>
                        Duplicate
                      </button>
                      <button type="button" className="mg-danger" onClick={() => void remove()}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </form>

              {current && (
                <section className="sq-leads" aria-label="Leads in this sequence">
                  <div className="mg-bar">
                    <h2 className="sq-title">Leads</h2>
                    <span className="mg-grow" />
                    <Link className="lv-button" href="/studio/leads">
                      Add leads from the list
                    </Link>
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || !current.counts.pending}
                      onClick={() => void approveBatch()}
                    >
                      Approve {current.counts.pending ? `${current.counts.pending} waiting` : "batch"}…
                    </button>
                  </div>
                  <div className="mg-tabs" role="group" aria-label="Lead state">
                    {tabs.map((t) => (
                      <button key={t.key} type="button" aria-pressed={status === t.key} onClick={() => go({ status: t.key })}>
                        {t.label}
                      </button>
                    ))}
                  </div>
                  {!rows ? null : rows.rows.length === 0 ? (
                    <Empty title="No leads here">
                      Select leads in the Leads list and choose “Add to sequence”. They wait here until you approve the batch.
                    </Empty>
                  ) : (
                    <table className="mg-table sq-table">
                      <caption className="sr-only">Leads in {current.name}</caption>
                      <thead>
                        <tr>
                          <th scope="col">Lead</th>
                          <th scope="col">Progress</th>
                          <th scope="col">State</th>
                          <th scope="col">
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.rows.map((r) => (
                          <tr key={r.lead_id} data-status={r.status}>
                            <td>
                              <Link href={"/studio/leads/" + r.lead_id}>{r.name}</Link>
                            </td>
                            <td>
                              {r.status === "completed" ? `All ${r.steps} steps` : `Step ${Math.min(r.step + 1, r.steps)} of ${r.steps}`}
                              {r.next_day !== null && !r.waiting && <small> · next on day {r.next_day}</small>}
                            </td>
                            <td>
                              <span className="mg-status" data-status={r.waiting ? "draft" : r.status === "active" ? "scheduled" : r.status === "completed" ? "sent" : "failed"}>
                                {r.waiting ? "Waiting for approval" : r.status === "active" ? "Running" : r.status === "completed" ? "Finished" : "Stopped"}
                              </span>
                              {r.stop_reason && <small> · {r.stop_reason}</small>}
                            </td>
                            <td className="sq-row-actions">
                              {r.status === "active" && (
                                <>
                                  <button type="button" aria-label={`Log a reply from ${r.name}`} onClick={() => void logReply(r.lead_id, r.name)}>
                                    Log reply
                                  </button>
                                  <button type="button" className="mg-danger" aria-label={`Stop the sequence for ${r.name}`} onClick={() => void stopLead(r.lead_id, r.name)}>
                                    Stop
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {pages > 1 && (
                    <div className="mg-pager">
                      <button type="button" disabled={page <= 1} onClick={() => go({ page: String(page - 1) })}>
                        Previous
                      </button>
                      <span>
                        Page {page} of {pages}
                      </span>
                      <button type="button" disabled={page >= pages} onClick={() => go({ page: String(page + 1) })}>
                        Next
                      </button>
                    </div>
                  )}
                </section>
              )}
            </div>
          ) : (
            <Empty title="Choose a sequence">Pick one on the left, or create a new one.</Empty>
          )}
        </div>
      )}
    </div>
  );
}
