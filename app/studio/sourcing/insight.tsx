"use client";
import { useCallback, useEffect, useState } from "react";
import { Globe } from "lucide-react";
import type { Lead } from "../../../lib/studio/model";
import { useToast } from "../toast";
import { act, load, safeHref, type LeadInsightData } from "./api";
import "./sourcing.css";

const kinds: Record<string, string> = { email: "Email", phone: "Phone", whatsapp: "WhatsApp", social: "Social", address: "Address", hours: "Hours" };
const signed = (n: number) => (n > 0 ? "+" + n : "−" + Math.abs(n));

/** Score explanation and the result of the website check, on the lead overview. */
export function LeadInsight({ l, reload }: { l: Lead; reload: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<LeadInsightData>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = l.version;
  const fetchIt = useCallback(
    () =>
      load<LeadInsightData>("lead", { id: l.id })
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [l.id],
  );
  // the lead's version changes whenever it is saved, so the explanation follows every edit
  useEffect(() => {
    void fetchIt();
  }, [fetchIt, version]);

  const check = async () => {
    setBusy(true);
    try {
      const r = await act<{ message: string }>({ op: "enrich", id: l.id, version: l.version });
      toast("Website checked: " + r.message);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not check the website", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const e = data?.enrichment;
  return (
    <section className="sr-insight" aria-labelledby={`sr-ins-${l.id}`}>
      <h3 id={`sr-ins-${l.id}`}>Score and website check</h3>
      {error && <p className="mg-error">{error}</p>}
      {data && (
        <>
          <p className="sr-total">
            <strong>{data.total}</strong>/100
          </p>
          <ul className="sr-items" aria-label="Why this score">
            {data.items.map((i, k) => (
              <li key={k} data-sign={i.points < 0 ? "neg" : "pos"}>
                <b>{signed(i.points)}</b> {i.label}
              </li>
            ))}
            {data.items.length === 0 && <li>No points yet</li>}
          </ul>
        </>
      )}
      {e ? (
        <div className="sr-check-result">
          <p className="st-sub">
            Checked {new Date(e.at).toLocaleDateString()} · {e.site}
          </p>
          {e.diagnosis.length > 0 ? (
            <ul className="sr-tags" aria-label="Website findings">
              {e.diagnosis.map((d) => (
                <li key={d.tag} title={d.detail}>
                  <span className="mg-chip">{d.tag.replaceAll("-", " ")}</span> {d.detail}
                </li>
              ))}
            </ul>
          ) : (
            <p>No problems found on the pages that were read.</p>
          )}
          {e.facts.length > 0 && (
            <dl className="sr-facts-list">
              {e.facts.map((f, i) => {
                const src = safeHref(f.source);
                return (
                  <div key={i}>
                    <dt>{kinds[f.kind] ?? f.kind}</dt>
                    <dd>
                      {f.value}
                      {f.detail && <small> ({f.detail})</small>}{" "}
                      {src && (
                        <a href={src} target="_blank" rel="noreferrer noopener" aria-label={`Source of ${f.value}`}>
                          source
                        </a>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {e.skipped.length > 0 && (
            <details className="sr-details">
              <summary>{e.skipped.length} pages were not read</summary>
              <ul>
                {e.skipped.map((s, i) => (
                  <li key={i}>
                    {s.url} — {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <p>{data?.website ? "Not checked yet." : "Add the business website to check it."}</p>
      )}
      <button type="button" disabled={busy || !l.profile.website} onClick={() => void check()}>
        <Globe size={15} aria-hidden="true" /> {busy ? "Checking…" : e ? "Check again" : "Check website"}
      </button>
      <p className="sr-fine">Reads only the business’s own public home, contact and about pages, follows robots.txt and never opens login pages.</p>
    </section>
  );
}
