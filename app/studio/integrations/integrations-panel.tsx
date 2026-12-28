"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, KeyRound, Webhook } from "lucide-react";
import { post, readJson } from "../client";
import { useAsk } from "../dialog";
import { Select } from "../select";
import { useToast } from "../toast";
import { Empty, PageHead } from "../ui";
import "../platform/platform.css";

type Key = { id: string; name: string; prefix: string; scopes: string[]; createdAt: string; expiresAt: string | null; lastUsedAt: string | null; revoked: boolean };
type Hook = { id: string; url: string; events: string[]; active: boolean; secretHint: string; disabledReason: string; createdAt: string; pending: number; failed: number };
type Delivery = { id: string; endpointId: string; type: string; status: string; attempts: number; lastStatus: number | null; lastError: string; createdAt: string; nextAttemptAt: string };
type Offsite = { kind: "off" | "local" | "s3"; intervalHours: number; path: string; endpoint: string; bucket: string; region: string; prefix: string };
type Run = { id: number; ts: string; target: string; name: string; bytes: number; status: string; verified: boolean; detail: string };
type Data = {
  keys: Key[];
  scopes: { id: string; help: string }[];
  webhooks: Hook[];
  events: { id: string; help: string }[];
  deliveries: Delivery[];
  offsite: { config: Offsite; runs: Run[]; due: boolean; s3Configured: boolean };
  message?: string;
  secret?: { label: string; value: string };
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");
const tone = (s: string) => (s === "success" || s === "ok" ? "good" : s === "dead" || s === "failed" || s.includes("failed") ? "bad" : "warn");
const kinds = [
  { value: "off", label: "Off" },
  { value: "local", label: "Folder on this server" },
  { value: "s3", label: "S3-compatible storage" },
];

/** Owner only: API keys for n8n/Zapier/Make, signed outgoing webhooks and the scheduled off-site backup. */
export function Integrations() {
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [secret, setSecret] = useState<{ label: string; value: string }>();
  const [scopes, setScopes] = useState<string[]>(["leads:read"]);
  const [events, setEvents] = useState<string[]>(["lead.created", "lead.stage_changed", "reply.received", "lead.won"]);
  const [cfg, setCfg] = useState<Offsite>();

  const load = useCallback(
    () =>
      fetch("/api/studio/integrations", { cache: "no-store" })
        .then((r) => readJson<Data>(r))
        .then((d) => {
          setData(d);
          setCfg((c) => c ?? d.offsite.config);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function act(name: string, body: Record<string, unknown>, then?: () => void) {
    setBusy(name);
    try {
      const r = await post<Data>("/api/studio/integrations", body);
      setData(r);
      if (r.secret) setSecret(r.secret);
      toast(r.message ?? "Saved");
      then?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied");
    } catch {
      toast("Select the text and copy it by hand", { tone: "error" });
    }
  };
  const toggle = (list: string[], v: string, set: (l: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  function createKey(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void act("key", { op: "key-create", name: f.get("name"), scopes, days: Number(f.get("days")) || undefined }, () => form.reset());
  }
  function createHook(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void act("hook", { op: "hook-create", url: f.get("url"), events }, () => form.reset());
  }
  async function revoke(k: Key) {
    if (await ask.confirm({ title: `Revoke “${k.name}”?`, body: <p>Anything using this key (n8n, Zapier, Make, scripts) stops working at once. This cannot be undone.</p>, confirm: "Revoke key", tone: "danger" }))
      void act("rev-" + k.id, { op: "key-revoke", id: k.id });
  }
  async function removeHook(h: Hook) {
    if (await ask.confirm({ title: "Delete this webhook?", body: <p>{h.url}<br />Queued deliveries for it are dropped.</p>, confirm: "Delete webhook", tone: "danger" }))
      void act("del-" + h.id, { op: "hook-delete", id: h.id });
  }
  async function rotate(h: Hook) {
    if (await ask.confirm({ title: "Rotate the signing secret?", body: <p>The old secret stops verifying immediately. You will see the new one once.</p>, confirm: "Rotate secret" }))
      void act("rot-" + h.id, { op: "hook-rotate", id: h.id });
  }
  const host = typeof location === "undefined" ? "https://studio.example.com" : location.origin;

  return (
    <div className="st-page">
      <PageHead title="Integrations" sub="Connect n8n, Zapier or Make with a read-only API and signed webhooks, and keep an off-site copy of your data." />
      {error && !data ? (
        <Empty title="Integrations could not be loaded">{error}</Empty>
      ) : !data || !cfg ? (
        <div className="mg-skeleton" aria-busy="true" aria-label="Loading integrations" />
      ) : (
        <>
          {secret && (
            <div className="pl-secret pl-fade" role="status">
              <strong>{secret.label} (shown once)</strong>
              <code>{secret.value}</code>
              <p className="pl-muted">Store it in your automation tool now. Studio keeps only a fingerprint, so it cannot show this again.</p>
              <div className="pl-actions">
                <button type="button" onClick={() => void copy(secret.value)}>
                  <Copy size={14} aria-hidden="true" /> Copy
                </button>
                <button type="button" onClick={() => setSecret(undefined)}>
                  I have stored it
                </button>
              </div>
            </div>
          )}

          <section className="pl-card" aria-labelledby="keys-h">
            <h2 id="keys-h">
              <KeyRound size={17} aria-hidden="true" /> API keys
            </h2>
            <p>Read-only access for automations. Choose the smallest set of scopes the tool needs. Message text is never available through the API.</p>
            <form className="pl-form" onSubmit={createKey}>
              <label>
                Name
                <input name="name" type="text" required maxLength={60} placeholder="n8n lead sync" />
              </label>
              <label>
                Expires after (days, optional)
                <input name="days" type="number" min={1} max={730} placeholder="Never" />
              </label>
              <button type="submit" className="primary" disabled={busy === "key" || !scopes.length}>
                Create key
              </button>
            </form>
            <fieldset className="pl-checks">
              <legend>Scopes</legend>
              {data.scopes.map((s) => (
                <label key={s.id} title={s.help}>
                  <input type="checkbox" checked={scopes.includes(s.id)} onChange={() => toggle(scopes, s.id, setScopes)} />
                  <span>
                    <code>{s.id}</code> <span className="pl-muted">{s.help}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {data.keys.length === 0 ? (
              <p className="pl-note" style={{ marginTop: 14 }}>No API keys yet.</p>
            ) : (
              <div className="pl-table" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Key</th>
                      <th>Scopes</th>
                      <th>Last used</th>
                      <th>
                        <span className="pl-sr">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="pl-rows">
                    {data.keys.map((k) => (
                      <tr key={k.id}>
                        <td>
                          {k.name}
                          {k.revoked && <> <span className="pl-pill" data-tone="bad">revoked</span></>}
                          {k.expiresAt && !k.revoked && <div className="pl-muted">Expires {when(k.expiresAt)}</div>}
                        </td>
                        <td>
                          <code>{k.prefix}</code>
                        </td>
                        <td>{k.scopes.join(", ")}</td>
                        <td>{when(k.lastUsedAt)}</td>
                        <td>{!k.revoked && <button type="button" className="pl-btn pl-danger" onClick={() => void revoke(k)}>Revoke</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <pre className="pl-code">{`curl -H "Authorization: Bearer dvk_…" "${host}/api/v1/leads?limit=25"
# GET /api/v1/leads, /api/v1/leads/{id}, /api/v1/messages, /api/v1/me`}</pre>
          </section>

          <section className="pl-card" aria-labelledby="hooks-h">
            <h2 id="hooks-h">
              <Webhook size={17} aria-hidden="true" /> Outgoing webhooks
            </h2>
            <p>Studio posts a signed JSON event to your URL. Failed deliveries are retried after 1 min, 5 min, 30 min, 2 h and 12 h, then marked failed. Events carry ids, names and stages, never contact details or message text.</p>
            <form className="pl-form" onSubmit={createHook}>
              <label style={{ gridColumn: "1 / -1" }}>
                Destination URL (https)
                <input name="url" type="url" required maxLength={500} placeholder="https://n8n.example.com/webhook/studio" />
              </label>
              <button type="submit" className="primary" disabled={busy === "hook" || !events.length}>
                Add webhook
              </button>
            </form>
            <fieldset className="pl-checks">
              <legend>Events</legend>
              {data.events.map((s) => (
                <label key={s.id} title={s.help}>
                  <input type="checkbox" checked={events.includes(s.id)} onChange={() => toggle(events, s.id, setEvents)} />
                  <span>
                    <code>{s.id}</code>
                  </span>
                </label>
              ))}
            </fieldset>
            {data.webhooks.length === 0 ? (
              <p className="pl-note" style={{ marginTop: 14 }}>No webhooks yet.</p>
            ) : (
              <div className="pl-table" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>URL</th>
                      <th>Events</th>
                      <th>Status</th>
                      <th>
                        <span className="pl-sr">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="pl-rows">
                    {data.webhooks.map((h) => (
                      <tr key={h.id}>
                        <td>
                          <code>{h.url}</code>
                          <div className="pl-muted">Secret {h.secretHint}</div>
                        </td>
                        <td>{h.events.join(", ")}</td>
                        <td>
                          <span className="pl-pill" data-tone={h.active ? "good" : "warn"}>{h.active ? "Active" : "Paused"}</span>
                          {(h.pending > 0 || h.failed > 0) && <div className="pl-muted">{h.pending} waiting · {h.failed} failed</div>}
                        </td>
                        <td>
                          <div className="pl-actions">
                            <button type="button" onClick={() => void act("test-" + h.id, { op: "hook-test", id: h.id })}>Send test</button>
                            <button type="button" onClick={() => void act("tog-" + h.id, { op: "hook-update", id: h.id, active: !h.active })}>{h.active ? "Pause" : "Resume"}</button>
                            <button type="button" onClick={() => void rotate(h)}>Rotate secret</button>
                            <button type="button" className="pl-danger" onClick={() => void removeHook(h)}>Delete</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3 style={{ margin: "18px 0 6px", fontSize: 15 }}>Recent deliveries</h3>
            {data.deliveries.length === 0 ? (
              <p className="pl-note">Nothing sent yet.</p>
            ) : (
              <div className="pl-table">
                <table>
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Status</th>
                      <th>Tries</th>
                      <th>When</th>
                      <th>
                        <span className="pl-sr">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="pl-rows">
                    {data.deliveries.map((d) => (
                      <tr key={d.id}>
                        <td><code>{d.type}</code></td>
                        <td>
                          <span className="pl-pill" data-tone={tone(d.status)}>{d.status === "dead" ? "failed" : d.status}</span>
                          {d.lastError && <div className="pl-muted">{d.lastError}</div>}
                          {d.status === "pending" && d.attempts > 0 && <div className="pl-muted">Next try {when(d.nextAttemptAt)}</div>}
                        </td>
                        <td>{d.attempts}</td>
                        <td className="pl-muted">{when(d.createdAt)}</td>
                        <td>{d.status === "dead" && <button type="button" className="pl-btn" onClick={() => void act("retry-" + d.id, { op: "hook-retry", id: d.id })}>Retry</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="pl-actions" style={{ marginTop: 10 }}>
              <button type="button" disabled={busy === "run"} onClick={() => void act("run", { op: "hook-run" })}>Send pending now</button>
            </div>
            <p className="pl-note" style={{ marginTop: 12 }}>Verify a delivery: compute HMAC-SHA256 of <code>{"{t}.{raw body}"}</code> with your signing secret and compare it with <code>v1</code> in the <code>X-Studio-Signature</code> header (<code>t=…,v1=…</code>). Reject timestamps older than 5 minutes. <code>X-Studio-Delivery</code> is the same on every retry: use it to ignore duplicates.</p>
          </section>

          <section className="pl-card" aria-labelledby="off-h">
            <h2 id="off-h">Off-site backup</h2>
            <p>A scheduled copy of the database goes to storage you control, is downloaded again, compared and test-restored. Backups contain personal data: use a private location and encryption at rest. Credentials for S3 come only from the server environment (<code>STUDIO_BACKUP_S3_KEY_ID</code>, <code>STUDIO_BACKUP_S3_SECRET</code>).</p>
            <form
              className="pl-form"
              onSubmit={(e) => {
                e.preventDefault();
                void act("off", { op: "offsite-save", config: cfg });
              }}
            >
              <div className="fs-field">
                <span className="fs-label">Destination</span>
                <Select label="Backup destination" valueInName className="fs-select" options={kinds} value={[cfg.kind]} onChange={([v]) => setCfg({ ...cfg, kind: v as Offsite["kind"] })} />
              </div>
              <label>
                Every (hours)
                <input type="number" min={1} max={168} value={cfg.intervalHours} onChange={(e) => setCfg({ ...cfg, intervalHours: Number(e.target.value) })} />
              </label>
              {cfg.kind === "local" && (
                <label style={{ gridColumn: "1 / -1" }}>
                  Absolute folder path
                  <input type="text" value={cfg.path} maxLength={400} placeholder="/mnt/backup/studio" onChange={(e) => setCfg({ ...cfg, path: e.target.value })} />
                </label>
              )}
              {cfg.kind === "s3" && (
                <>
                  <label>
                    Endpoint
                    <input type="url" value={cfg.endpoint} maxLength={200} placeholder="https://s3.eu-west-1.amazonaws.com" onChange={(e) => setCfg({ ...cfg, endpoint: e.target.value })} />
                  </label>
                  <label>
                    Bucket
                    <input type="text" value={cfg.bucket} maxLength={80} onChange={(e) => setCfg({ ...cfg, bucket: e.target.value })} />
                  </label>
                  <label>
                    Region
                    <input type="text" value={cfg.region} maxLength={40} onChange={(e) => setCfg({ ...cfg, region: e.target.value })} />
                  </label>
                  <label>
                    Folder prefix
                    <input type="text" value={cfg.prefix} maxLength={80} onChange={(e) => setCfg({ ...cfg, prefix: e.target.value })} />
                  </label>
                </>
              )}
              <button type="submit" className="primary" disabled={busy === "off"}>Save settings</button>
            </form>
            {cfg.kind === "s3" && !data.offsite.s3Configured && (
              <p className="pl-note" role="status">S3 credentials are not set on the server yet, so runs will fail until you add them.</p>
            )}
            <div className="pl-actions" style={{ margin: "12px 0" }}>
              <button type="button" disabled={busy === "offrun" || data.offsite.config.kind === "off"} onClick={() => void act("offrun", { op: "offsite-run" })}>
                Back up and test restore now
              </button>
              {data.offsite.config.kind !== "off" && <span className="pl-muted">{data.offsite.due ? "A backup is due. The worker runs it on its next pass." : "Next one is not due yet."}</span>}
            </div>
            {data.offsite.runs.length === 0 ? (
              <p className="pl-note">No off-site runs yet.</p>
            ) : (
              <div className="pl-table">
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Where</th>
                      <th>Result</th>
                      <th>Restore test</th>
                    </tr>
                  </thead>
                  <tbody className="pl-rows">
                    {data.offsite.runs.map((r) => (
                      <tr key={r.id}>
                        <td className="pl-muted">{when(r.ts)}</td>
                        <td>{r.target}</td>
                        <td>
                          <span className="pl-pill" data-tone={tone(r.status)}>{r.status}</span>
                        </td>
                        <td className="pl-muted">{r.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
