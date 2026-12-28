"use client";
import { useCallback, useEffect, useState } from "react";
import { Info } from "lucide-react";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { act, load, type SettingsData } from "./api";
import "./sourcing.css";

type W = SettingsData["weights"];
const tagLabel = (t: string) =>
  ({
    "no-https": "No HTTPS",
    "no-viewport": "No mobile viewport",
    slow: "Slow website",
    "old-builder": "Outdated site builder",
    "no-contact-form": "No contact form",
    "no-booking": "No booking button",
    "broken-links": "Broken links",
  })[t] ?? t;
const tagHelp: Record<string, string> = {
  "no-https": "The site opens as “Not secure”.",
  "no-viewport": "Not set up for phones.",
  slow: "Home page slow to load, or a poor PageSpeed mobile score.",
  "old-builder": "Wix, Blogger, Weebly, old WordPress or legacy markup.",
  "no-contact-form": "No enquiry form on the pages that were read.",
  "no-booking": "No booking or appointment button.",
  "broken-links": "Checked links that lead to “not found”.",
};

/** Owner-editable lead scoring weights (Settings). Saving re-scores every lead. */
export function ScoringSettings() {
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<SettingsData>();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(
    () =>
      load<SettingsData>("settings")
        .then((d) => {
          setData(d);
          setDraft(flat(d.weights));
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load the scoring settings")),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const bad = (v: string, min: number, max: number) => v.trim() === "" || !Number.isInteger(Number(v)) || Number(v) < min || Number(v) > max;
  const invalid = data
    ? [
        ...data.fields.map((f) => [f.key, f.cap ? bad(draft[f.key], 0, 100) : bad(draft[f.key], -50, 50)] as const),
        ...data.tags.map((t) => ["d." + t, bad(draft["d." + t], -50, 50)] as const),
      ].filter(([, b]) => b)
    : [];
  const changed = data ? JSON.stringify(draft) !== JSON.stringify(flat(data.weights)) : false;

  const save = async () => {
    if (!data) return;
    const ok = await ask.confirm({
      title: "Save these scoring weights?",
      body: "Every lead is scored again with the new weights. The score only ranks leads; it never sends anything.",
      confirm: "Save and re-score",
      tone: "primary",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const weights: Record<string, unknown> = { diagnosis: {} };
      for (const f of data.fields) weights[f.key] = Number(draft[f.key]);
      for (const t of data.tags) (weights.diagnosis as Record<string, number>)[t] = Number(draft["d." + t]);
      const r = await act<{ message: string }>({ op: "scoringSave", weights });
      toast(r.message);
      window.dispatchEvent(new Event("studio:changed"));
      await reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (!(await ask.confirm({ title: "Reset scoring to the defaults?", body: "Your weights are replaced and every lead is scored again.", confirm: "Reset", tone: "danger" }))) return;
    setBusy(true);
    try {
      toast((await act<{ message: string }>({ op: "scoringReset" })).message);
      await reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not reset", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mg-section sr-scoring" aria-labelledby="sr-scoring-title">
      <h2 id="sr-scoring-title">Lead scoring</h2>
      <div className="mg-banner">
        <Info size={16} aria-hidden="true" />
        <span>
          The score (0–100) ranks leads by how likely they need a new website. Change the points below; the explanation on each lead (“+35 No website, +10 4.5★ rating”) follows your
          weights. Use a negative number to push a lead down.
        </span>
      </div>
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load the scoring settings</strong>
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
      ) : (
        <form
          className="mg-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="sr-weights">
            {data.fields.map((f) => (
              <label key={f.key} data-invalid={invalid.some(([k]) => k === f.key)}>
                <span>{f.label}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={f.cap ? 0 : -50}
                  max={f.cap ? 100 : 50}
                  value={draft[f.key] ?? ""}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                  aria-describedby={`sr-h-${f.key}`}
                />
                <small id={`sr-h-${f.key}`}>{f.help}</small>
              </label>
            ))}
          </div>
          <h3>Website check findings</h3>
          <p className="st-sub">Points added when “Check website” finds the problem. They are capped together by “Site check cap”.</p>
          <div className="sr-weights">
            {data.tags.map((t) => (
              <label key={t} data-invalid={invalid.some(([k]) => k === "d." + t)}>
                <span>{tagLabel(t)}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={-50}
                  max={50}
                  value={draft["d." + t] ?? ""}
                  onChange={(e) => setDraft({ ...draft, ["d." + t]: e.target.value })}
                  aria-describedby={`sr-h-${t}`}
                />
                <small id={`sr-h-${t}`}>{tagHelp[t]}</small>
              </label>
            ))}
          </div>
          {invalid.length > 0 && (
            <p className="mg-error" role="alert">
              Use whole numbers: −50 to 50 for points, 0 to 100 for caps.
            </p>
          )}
          <div className="mg-actions">
            <button className="primary" disabled={busy || invalid.length > 0 || !changed}>
              Save weights
            </button>
            <button type="button" disabled={busy} onClick={() => void reset()}>
              Reset to defaults
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function flat(w: W) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(w)) {
    if (k === "diagnosis") for (const [t, n] of Object.entries(v as Record<string, number>)) out["d." + t] = String(n);
    else out[k] = String(v);
  }
  return out;
}
