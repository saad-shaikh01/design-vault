"use client";
import { useEffect, useRef, useState } from "react";
import { Download, FileUp, Info, TriangleAlert } from "lucide-react";
import { useToast } from "../toast";
import { Select } from "../select";
import { act, download } from "./api";

type Inspect = { stage: string; headers: string[]; rows: number; sample: string[][]; suggested: Record<string, number> };
type Preview = {
  total: number;
  valid: number;
  fresh: number;
  duplicates: number;
  duplicateRows: { row: number; name: string; reason: string }[];
  errorCount: number;
  errors: { row: number; field: string; message: string; value: string }[];
  errorCsv: string;
  sample: { name: string; industry: string; city: string; email: string; phone: string; website: string }[];
};
const fieldsList = [
  ["name", "Business name", true],
  ["industry", "Industry", false],
  ["city", "City", false],
  ["contact", "Contact person", false],
  ["email", "Email", false],
  ["phone", "Phone", false],
  ["website", "Website", false],
  ["services", "Services", false],
  ["hours", "Opening hours", false],
  ["about", "About", false],
  ["social", "Social profile", false],
  ["rating", "Rating", false],
  ["reviews", "Review count", false],
  ["placeId", "Google place ID", false],
] as const;
const sources = [
  { key: "file", label: "Upload a CSV file" },
  { key: "paste", label: "Paste CSV text" },
  { key: "sheet", label: "Google Sheets link" },
] as const;

export function Import({ openReview }: { openReview: () => void }) {
  const toast = useToast();
  const [source, setSource] = useState<(typeof sources)[number]["key"]>("file");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState("");
  const [info, setInfo] = useState<Inspect>();
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [defaults, setDefaults] = useState({ industry: "", city: "", source: "" });
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ message: string; errorCsv: string }>();
  const title = useRef<HTMLHeadingElement>(null);

  const read = async () => {
    setBusy(true);
    setError("");
    setDone(undefined);
    try {
      const r = await act<Inspect>({ op: "inspect", ...(source === "sheet" ? { sheet } : { text }), label: fileName || (source === "paste" ? "Pasted CSV" : "Import") });
      setInfo(r);
      setMapping(r.suggested);
      setPreview(undefined);
    } catch (e) {
      setInfo(undefined);
      setError(e instanceof Error ? e.message : "Could not read that file");
    } finally {
      setBusy(false);
    }
  };
  // a changed column choice re-checks the file; older answers are cancelled so the preview never shows stale numbers
  const sig = JSON.stringify([mapping, defaults]);
  useEffect(() => {
    if (!info) return;
    let live = true;
    const t = setTimeout(() => {
      act<Preview>({ op: "preview", stage: info.stage, mapping, defaults: clean(defaults) })
        .then((p) => {
          if (!live) return;
          setPreview(p);
          setError("");
        })
        .catch((e) => {
          if (!live) return;
          setPreview(undefined);
          setError(e instanceof Error ? e.message : "Could not check the file");
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // sig covers mapping and defaults
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, sig]);

  const commit = async () => {
    if (!info || !preview) return;
    setBusy(true);
    try {
      const r = await act<{ message: string; errorCsv: string }>({ op: "commit", stage: info.stage, mapping, defaults: clean(defaults) });
      setDone(r);
      setInfo(undefined);
      setPreview(undefined);
      setText("");
      setFileName("");
      toast(r.message);
      window.dispatchEvent(new Event("studio:changed"));
      setTimeout(() => title.current?.focus(), 0);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not import", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const options = info ? [{ value: "", label: "Not in the file" }, ...info.headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))] : [];
  const ready = !!preview && preview.fresh > 0 && mapping.name !== undefined;

  return (
    <section aria-labelledby="sr-import-title">
      <h2 id="sr-import-title" ref={title} tabIndex={-1} className="sr-h">
        Import businesses
      </h2>
      {done && (
        <div className="mg-banner" role="status">
          <Info size={16} aria-hidden="true" />
          <span>
            {done.message}.{" "}
            <button type="button" className="sr-link" onClick={openReview}>
              Open the review queue
            </button>
            {done.errorCsv && (
              <>
                {" · "}
                <button type="button" className="sr-link" onClick={() => download("import-errors.csv", done.errorCsv)}>
                  Download the error report
                </button>
              </>
            )}
          </span>
        </div>
      )}
      <div className="mg-form sr-source">
        <div className="mg-tabs" role="group" aria-label="Where the businesses come from">
          {sources.map((s) => (
            <button key={s.key} type="button" aria-pressed={source === s.key} onClick={() => setSource(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
        {source === "file" && (
          <label className="sr-file">
            <span>
              <FileUp size={16} aria-hidden="true" /> CSV file (up to 5 MB, 10,000 rows)
            </span>
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 5_000_000) return void setError("Use a file up to 5 MB");
                setFileName(f.name);
                setText(await f.text());
                setError("");
              }}
            />
            {fileName && <small>Loaded {fileName}</small>}
          </label>
        )}
        {source === "paste" && (
          <label>
            CSV text
            <textarea value={text} rows={7} spellCheck={false} placeholder={"Business name,City,Phone\nBrightside Dental,Leeds,0113 496 0000"} onChange={(e) => setText(e.target.value)} />
          </label>
        )}
        {source === "sheet" && (
          <label>
            Google Sheets link
            <input type="url" value={sheet} placeholder="https://docs.google.com/spreadsheets/d/…/edit" onChange={(e) => setSheet(e.target.value)} />
            <small>
              Share the sheet as “Anyone with the link can view”. Studio only reads its CSV export link; it never signs in to Google.
            </small>
          </label>
        )}
        <div>
          <button type="button" className="primary" disabled={busy || (source === "sheet" ? !sheet.trim() : !text.trim())} onClick={() => void read()}>
            {busy && !info ? "Reading…" : "Read the file"}
          </button>
        </div>
      </div>

      {error && (
        <div className="st-error" role="alert">
          <strong>Problem with the file</strong>
          <span>{error}</span>
        </div>
      )}

      {info && (
        <div className="sr-step">
          <h3>Match your columns</h3>
          <p className="st-sub">
            {info.rows.toLocaleString("en")} rows found. Studio guessed the columns below; change any that are wrong. Only the business name is required.
          </p>
          <table className="mg-table sr-map">
            <caption className="sr-only">Column mapping</caption>
            <thead>
              <tr>
                <th scope="col">Studio field</th>
                <th scope="col">Column in your file</th>
                <th scope="col">First rows</th>
              </tr>
            </thead>
            <tbody>
              {fieldsList.map(([key, label, required]) => {
                const col = mapping[key];
                return (
                  <tr key={key}>
                    <th scope="row">
                      {label}
                      {required && <abbr title="required"> *</abbr>}
                    </th>
                    <td>
                      <Select
                        label={`Column for ${label}`}
                        options={options}
                        value={[col === undefined ? "" : String(col)]}
                        valueInName
                        fixed
                        onChange={([v]) => {
                          const next = { ...mapping };
                          if (v === "") delete next[key];
                          else next[key] = Number(v);
                          setMapping(next);
                        }}
                      />
                    </td>
                    <td className="sr-sample">{col === undefined ? <em>—</em> : info.sample.map((r) => r[col]).filter(Boolean).slice(0, 3).join(" · ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mg-row sr-defaults">
            <label>
              Industry when the column is empty
              <input value={defaults.industry} maxLength={80} onChange={(e) => setDefaults({ ...defaults, industry: e.target.value })} />
            </label>
            <label>
              City when the column is empty
              <input value={defaults.city} maxLength={120} onChange={(e) => setDefaults({ ...defaults, city: e.target.value })} />
            </label>
          </div>
        </div>
      )}

      {info && preview && (
        <div className="sr-step" aria-live="polite">
          <h3>Check before sending to review</h3>
          <div className="sr-stats">
            <span className="mg-chip">{preview.total.toLocaleString("en")} rows</span>
            <span className="mg-status" data-status="sent">
              {preview.fresh.toLocaleString("en")} new
            </span>
            <span className="mg-status" data-status="draft">
              {preview.duplicates.toLocaleString("en")} duplicates
            </span>
            <span className="mg-status" data-status={preview.errorCount ? "failed" : "sent"}>
              {preview.errorCount.toLocaleString("en")} with errors
            </span>
          </div>
          {preview.sample.length > 0 && (
            <table className="mg-table">
              <caption>First {preview.sample.length} new businesses</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Industry</th>
                  <th scope="col">City</th>
                  <th scope="col">Email</th>
                  <th scope="col">Phone</th>
                </tr>
              </thead>
              <tbody>
                {preview.sample.map((p, i) => (
                  <tr key={i}>
                    <td>{p.name}</td>
                    <td>{p.industry}</td>
                    <td>{p.city}</td>
                    <td>{p.email}</td>
                    <td>{p.phone}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {preview.duplicates > 0 && (
            <details className="sr-details">
              <summary>
                {preview.duplicates} already known (skipped)
              </summary>
              <ul>
                {preview.duplicateRows.map((d) => (
                  <li key={d.row}>
                    Line {d.row}: {d.name} — {d.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {preview.errorCount > 0 && (
            <details className="sr-details" open>
              <summary>
                <TriangleAlert size={14} aria-hidden="true" /> {preview.errorCount} rows have errors and will be skipped
              </summary>
              <ul>
                {preview.errors.map((e) => (
                  <li key={e.row + e.field}>
                    Line {e.row}, {e.field}: {e.message}
                    {e.value && <> (“{e.value}”)</>}
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => download("import-errors.csv", preview.errorCsv)}>
                <Download size={14} aria-hidden="true" /> Download the error report
              </button>
            </details>
          )}
          <div className="sr-commit">
            <button type="button" className="primary" disabled={busy || !ready} onClick={() => void commit()}>
              {busy ? "Sending…" : `Send ${preview.fresh.toLocaleString("en")} to the review queue`}
            </button>
            <small>Nothing becomes a lead yet. You approve each business in the review queue.</small>
          </div>
        </div>
      )}
    </section>
  );
}

const clean = (d: Record<string, string>) => Object.fromEntries(Object.entries(d).filter(([, v]) => v.trim()));
