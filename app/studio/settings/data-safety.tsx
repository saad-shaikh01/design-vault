"use client";
import { useCallback, useEffect, useState } from "react";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import type { BackupInfo } from "../../../lib/studio/backup/backup";
import type { ImportReport } from "../../../lib/studio/backup/suppression-csv";
import "../analytics/analytics.css";

const size = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const when = (iso: string) => new Date(iso).toLocaleString();
type List = { backups: BackupInfo[]; directory: string };

/** Backup now, restore instructions and suppression import/export. */
export function DataSafety() {
  const toast = useToast();
  const [list, setList] = useState<List>();
  const [busy, setBusy] = useState("");
  const [preview, setPreview] = useState<{ csv: string; name: string; report: ImportReport }>();
  const load = useCallback(() => {
    fetch("/api/studio/backup", { cache: "no-store" })
      .then((r) => readJson<List>(r))
      .then(setList)
      .catch(() => toast("Could not load backups", { tone: "error" }));
  }, [toast]);
  useEffect(load, [load]);

  async function act(name: string, body: Record<string, unknown>) {
    setBusy(name);
    try {
      const r = await post<List & { message: string }>("/api/studio/backup", body);
      setList({ backups: r.backups, directory: r.directory });
      toast(r.message);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy("import");
    try {
      if (file.size > 1_500_000) throw Error("File is too large (limit 1.5 MB)");
      const csv = await file.text();
      const r = await post<{ report: ImportReport }>("/api/studio/suppression", { csv, dryRun: true });
      setPreview({ csv, name: file.name, report: r.report });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Import failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }
  async function confirmImport() {
    if (!preview) return;
    setBusy("import");
    try {
      const r = await post<{ message: string }>("/api/studio/suppression", { csv: preview.csv });
      toast(r.message);
      setPreview(undefined);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Import failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <section className="mg-section" aria-labelledby="ds-backup">
        <h2 id="ds-backup">Backup</h2>
        <p>
          A backup is a snapshot of the whole database. It contains personal data (names, emails, phone numbers, replies), so it is saved only on this
          server, in a private folder, and is never uploaded or shown in logs. Download it only to storage you control.
        </p>
        <div className="an-actions">
          <button type="button" disabled={!!busy} onClick={() => void act("create", { op: "create" })}>
            {busy === "create" ? "Saving…" : "Back up now"}
          </button>
        </div>
        {list?.backups.length ? (
          <div className="an-table-wrap">
            <table className="mg-table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Type</th>
                  <th>Size</th>
                  <th>Created</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.backups.map((b) => (
                  <tr key={b.name}>
                    <td className="mg-mono">{b.name}</td>
                    <td>{b.kind === "pre-restore" ? "Before a restore" : "Manual"}</td>
                    <td>{size(b.bytes)}</td>
                    <td>{when(b.createdAt)}</td>
                    <td>
                      <div className="an-actions">
                        <button type="button" aria-label={`Verify ${b.name}`} disabled={!!busy} onClick={() => void act("verify", { op: "verify", name: b.name })}>
                          Verify
                        </button>
                        <a href={`/api/studio/backup?download=${encodeURIComponent(b.name)}`} download aria-label={`Download ${b.name}`}>
                          Download
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="dq-empty">{list ? "No backups yet. Back up before importing or changing a lot of data." : "Loading…"}</p>
        )}
        {list && <p className="st-sub">Saved in <span className="mg-mono">{list.directory}</span>. Old backups are never deleted automatically.</p>}
      </section>

      <section className="mg-section" aria-labelledby="ds-restore">
        <h2 id="ds-restore">Restore</h2>
        <p>Restoring replaces the current database, so it never happens from this page or by itself. It is a command run on the server:</p>
        <ol className="an-steps">
          <li>Stop Studio and the worker (<span className="mg-mono">npm run studio:worker</span>).</li>
          <li>Check the file first. This changes nothing:</li>
        </ol>
        <code className="an-code">npm run studio:restore -- path/to/studio-manual-….sqlite</code>
        <ol className="an-steps" start={3}>
          <li>Restore. The current database is saved as a “Before a restore” backup first, so you can undo it with the same command:</li>
        </ol>
        <code className="an-code">npm run studio:restore -- path/to/studio-manual-….sqlite --confirm</code>
        <p className="st-sub">An older backup is upgraded to the current format on a copy; a backup from a newer Studio is refused.</p>
      </section>

      <section className="mg-section" aria-labelledby="ds-supp">
        <h2 id="ds-supp">Suppression list import and export</h2>
        <p>
          Export the list for safekeeping or to share with another tool. Import adds entries from a CSV with a key column (email, phone or domain) and
          optional type and reason columns. Import can only add; it never removes anyone.
        </p>
        <div className="an-actions">
          <a href="/api/studio/suppression" download>
            Export suppression CSV
          </a>
          <label className="an-file">
            <input type="file" accept=".csv,text/csv" aria-label="Choose a suppression CSV to import" disabled={!!busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            <span>Import suppression CSV…</span>
          </label>
        </div>
        {preview && (
          <div className="mg-banner" role="group" aria-label="Import preview">
            <div>
              <strong>{preview.name}</strong>
              <p>
                {preview.report.added} to add, {preview.report.updated} to update, {preview.report.unchanged} already listed, {preview.report.skipped.length} skipped.
              </p>
              {preview.report.skipped.slice(0, 5).map((s) => (
                <p key={s.line} className="an-low">
                  Line {s.line}: {s.reason}
                </p>
              ))}
              <div className="an-actions">
                <button type="button" disabled={!!busy || preview.report.added + preview.report.updated === 0} onClick={() => void confirmImport()}>
                  Import {preview.report.added + preview.report.updated} entries
                </button>
                <button type="button" onClick={() => setPreview(undefined)}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
