"use client";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { FolderKanban, Rocket } from "lucide-react";
import { post } from "../client";
import { useToast } from "../toast";
import { Empty, PageHead } from "../ui";
import { api, changed, Chip, load, Pick, type PSummary } from "./common";
import type { PortalSettings } from "../../../lib/studio/portal/settings";

type Data = {
  projects: PSummary[];
  ready: { id: string; name: string; city: string }[];
  settings: PortalSettings;
  packages: { id: string; name: string; cap: number | null }[];
};
const filters = [
  { value: "", label: "All" }, { value: "brief", label: "Brief" }, { value: "active", label: "In progress" },
  { value: "review", label: "In review" }, { value: "delivered", label: "Delivered" }, { value: "closed", label: "Closed" },
];

export function Projects() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const tab = params.get("tab") === "settings" ? "settings" : "projects";
  const [status, setStatus] = useState("");
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [pkg, setPkg] = useState("");
  const reload = useCallback(() => {
    load<Data>(`status=${status}`)
      .then((d) => (setData(d), setError("")))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [status]);
  useEffect(reload, [reload]);
  const start = async (leadId: string) => {
    setBusy(leadId);
    try {
      const r = await post<{ id: string; message: string }>(api, { op: "project-create", leadId, packageId: pkg || undefined });
      toast(r.message);
      changed();
      router.push(`/studio/projects/${r.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start the project", { tone: "error" });
      setBusy("");
    }
  };
  const go = (key: string) => router.replace(`${path}?tab=${key}`, { scroll: false });
  return (
    <div className="st-page bl pj">
      <PageHead title="Projects" sub="Won clients become projects: brief, files to collect, milestones, revisions, a private client portal and a payment-aware delivery." />
      <div className="mg-tabs" role="group" aria-label="Projects sections">
        {[["projects", "Projects"], ["settings", "Portal settings"]].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => go(k)}>{l}</button>
        ))}
      </div>
      {error ? (
        <div className="st-error" role="alert"><strong>Could not load projects</strong><span>{error}</span><button type="button" onClick={reload}>Try again</button></div>
      ) : !data ? (
        <div className="mg-skeleton" aria-hidden="true"><span /><span /></div>
      ) : tab === "settings" ? (
        <PortalSettingsForm data={data} reload={reload} />
      ) : (
        <div className="bl-stack">
          {data.ready.length > 0 && (
            <section className="mg-form" aria-labelledby="pj-ready">
              <h2 id="pj-ready" className="sq-title">Won, ready to start</h2>
              <p className="bl-note">These clients said yes but have no project yet.</p>
              {data.packages.length > 0 && (
                <Pick label="Package (sets the revision limit)" value={pkg} options={[{ value: "", label: "No package" }, ...data.packages.map((p) => ({ value: p.id, label: p.name }))]} onChange={setPkg} />
              )}
              <ul className="bl-list">
                {data.ready.map((l) => (
                  <li key={l.id}>
                    <span><Link href={`/studio/leads/${l.id}`}>{l.name}</Link> <small className="bl-sub">{l.city}</small></span>
                    <button type="button" className="primary" disabled={!!busy} onClick={() => void start(l.id)}><Rocket size={14} aria-hidden="true" /> Start project</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="mg-bar">
            <div className="mg-tabs" role="group" aria-label="Filter by status" style={{ margin: 0 }}>
              {filters.map((f) => (
                <button key={f.value} type="button" aria-pressed={status === f.value} onClick={() => setStatus(f.value)}>{f.label}</button>
              ))}
            </div>
          </div>
          {data.projects.length === 0 ? (
            <Empty icon={<FolderKanban size={20} aria-hidden="true" />} title="No projects here">Start one from a won lead above, or from any lead&apos;s workspace.</Empty>
          ) : (
            <table className="mg-table bl-table">
              <caption className="sr-only">Projects</caption>
              <thead><tr><th scope="col">Project</th><th scope="col">Status</th><th scope="col">Progress</th><th scope="col">Needs you</th></tr></thead>
              <tbody>
                {data.projects.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/studio/projects/${p.id}`}>{p.name}</Link><small className="bl-sub">{p.lead_name}</small></td>
                    <td><Chip value={p.status} /></td>
                    <td><span className="pj-bar" role="img" aria-label={`${p.progress}% complete`}><i style={{ width: `${p.progress}%` }} /></span> <small className="bl-sub" style={{ display: "inline" }}>{p.progress}%</small></td>
                    <td>
                      {p.unread + p.pending_approvals + p.open_revisions === 0 ? <small className="bl-sub">Nothing</small> : (
                        <small className="bl-sub">
                          {p.unread > 0 && `${p.unread} new message${p.unread === 1 ? "" : "s"} · `}
                          {p.open_revisions > 0 && `${p.open_revisions} revision${p.open_revisions === 1 ? "" : "s"} · `}
                          {p.pending_approvals > 0 && `${p.pending_approvals} approval${p.pending_approvals === 1 ? "" : "s"} waiting`}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function PortalSettingsForm({ data, reload }: { data: Data; reload: () => void }) {
  const toast = useToast();
  const [s, setS] = useState(data.settings);
  const [caps, setCaps] = useState<Record<string, string>>(Object.fromEntries(data.packages.map((p) => [p.id, p.cap === null ? "" : String(p.cap)])));
  const [busy, setBusy] = useState(false);
  const num = (k: keyof PortalSettings, label: string, hint: string, min: number, max: number) => (
    <label>
      {label}
      <input type="number" min={min} max={max} value={s[k] as number} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
      <small className="bl-note">{hint}</small>
    </label>
  );
  const save = async () => {
    setBusy(true);
    try {
      await post(api, { op: "settings", settings: s });
      for (const p of data.packages) {
        const v = caps[p.id] ?? "";
        if ((v === "" ? null : Number(v)) !== p.cap) await post(api, { op: "package-cap", packageId: p.id, cap: v === "" ? null : Number(v) });
      }
      toast("Portal settings saved");
      changed();
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="mg-form" aria-label="Portal settings" onSubmit={(e) => (e.preventDefault(), void save())}>
      <p className="bl-note">The client portal is a private page opened by a secret link. Links expire and you can revoke them at any time. Studio never takes card details.</p>
      <div className="mg-row">
        {num("linkDays", "Link lifetime (days)", "How long a new portal link works.", 1, 365)}
        {num("defaultRevisionCap", "Revision rounds when a package has none", "Rounds the client may request.", 0, 20)}
      </div>
      <div className="mg-row">
        {num("maxUploadMb", "Largest upload (MB)", "Per file. Up to 25.", 1, 25)}
        {num("maxProjectMb", "Upload space per project (MB)", "Everything one client may upload.", 10, 1000)}
      </div>
      <label>
        Public review link
        <input value={s.reviewUrl} maxLength={500} placeholder="https://g.page/r/…" onChange={(e) => setS({ ...s, reviewUrl: e.target.value })} />
        <small className="bl-note">Google, Trustpilot or Facebook review page. Shown to the client after delivery. Leave empty to hide the button.</small>
      </label>
      {data.packages.length > 0 && (
        <fieldset className="bl-fs">
          <legend>Revision rounds per package</legend>
          {data.packages.map((p) => (
            <label key={p.id}>
              {p.name}
              <input type="number" min={0} max={20} value={caps[p.id] ?? ""} placeholder={`Default (${s.defaultRevisionCap})`} onChange={(e) => setCaps({ ...caps, [p.id]: e.target.value })} />
            </label>
          ))}
        </fieldset>
      )}
      <div className="mg-actions"><button type="submit" className="primary" disabled={busy}>Save settings</button></div>
    </form>
  );
}
