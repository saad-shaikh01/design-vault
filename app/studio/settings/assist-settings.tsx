"use client";
import { useCallback, useEffect, useState } from "react";
import type { assistGet } from "../../../lib/studio/assist/api";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { Select } from "../select";
import "../assist.css";

type State = ReturnType<typeof assistGet>;
const api = "/api/studio/assist";

/** AI assistance defaults: off for cloud models, local engine by default, monthly request limit. */
export function AssistSettings() {
  const toast = useToast();
  const [state, setState] = useState<State>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      fetch(api, { cache: "no-store" })
        .then((r) => readJson<State>(r))
        .then(setState)
        .catch((e) => toast(e instanceof Error ? e.message : "Could not load", { tone: "error" })),
    [toast],
  );
  useEffect(() => {
    void load();
  }, [load]);
  async function save(patch: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await post<State & { message: string }>(api, { op: "settings", settings: patch });
      setState(r);
      toast(r.message);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  if (!state) return null;
  const s = state.settings;
  const options = state.providers.filter((p) => p.id !== "local").map((p) => ({ value: p.id, label: `${p.id} · ${p.model}${p.enabled ? "" : " (not configured)"}`, disabled: !p.enabled }));
  return (
    <section className="mg-section as-set" aria-labelledby="as-set-h">
      <h2 id="as-set-h">AI assistance</h2>
      <p>
        Suggests opening lines, subject lines, reply classifications, reply drafts and audit summaries. It never sends a message or changes a stage by itself.
        The local engine uses templates on this computer. Turning cloud models on lets you send a lead&apos;s business name, industry, city, services and one
        audit finding (never email, phone, contact name or notes) to the provider you pick, after previewing it each time. Leads marked Do not contact or on
        the suppression list are never sent.
      </p>
      <label className="mg-check">
        <input type="checkbox" checked={s.cloudEnabled} disabled={busy} onChange={(e) => void save({ cloudEnabled: e.target.checked })} />
        Allow cloud and Ollama models (off by default)
      </label>
      <label className="as-field">
        <span>Model provider</span>
        <Select label="Model provider" valueInName disabled={busy || !s.cloudEnabled} options={options} value={[s.provider === "local" ? "" : s.provider]} onChange={([v]) => void save({ provider: v })} />
      </label>
      <form
        className="mg-add"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ monthlyCalls: Number(new FormData(e.currentTarget).get("monthlyCalls")) });
        }}
      >
        <label>
          Assist requests per month
          <input name="monthlyCalls" type="number" min={0} max={5000} defaultValue={s.monthlyCalls} key={s.monthlyCalls} />
        </label>
        <button disabled={busy}>Save limit</button>
      </form>
      <p>Used this month: {state.used} of {s.monthlyCalls}. Provider limits and prices are set with STUDIO_RATES and shown under API usage below.</p>
    </section>
  );
}
