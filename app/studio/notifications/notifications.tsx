"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, BellOff, Check } from "lucide-react";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { Empty, PageHead } from "../ui";
import { Select } from "../select";
import { LABELS, TYPES, type NotifyChannel, type NotifyType } from "../../../lib/studio/notify/types";
import type { NotifySettings } from "../../../lib/studio/notify/settings";
import "../messaging.css";
import "../analytics/analytics.css";
import "./notifications.css";

type Item = { id: string; ts: string; type: NotifyType; title: string; body: string; lead_id: string | null; link: string; read_at: string | null };
type State = {
  items: Item[];
  unread: number;
  settings: NotifySettings;
  timezone: string;
  quiet: boolean;
  capabilities: { telegramToken: boolean; emailMode: "mock" | "live" };
  lastDigest: string;
  digestPreview: string;
};
const COLUMNS: { key: NotifyChannel; label: string }[] = [
  { key: "app", label: "In app" },
  { key: "email", label: "Email" },
  { key: "telegram", label: "Telegram" },
  { key: "browser", label: "Browser" },
];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = ["00", "15", "30", "45"];
const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

/** Styled switch: a real checkbox underneath, so keyboard, focus and screen readers work. */
function Switch({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="nt-switch" data-disabled={disabled || undefined}>
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden="true" />
    </label>
  );
}
/** Time as two styled dropdowns (no operating-system time picker). */
function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [h, m] = value.split(":");
  return (
    <div className="nt-time" role="group" aria-label={label}>
      <Select
        label={`${label} hour`}
        valueInName
        fixed
        options={HOURS.map((x) => ({ value: x, label: x }))}
        value={[h]}
        onChange={([v]) => onChange(`${v}:${m}`)}
      />
      <b aria-hidden="true">:</b>
      <Select
        label={`${label} minute`}
        valueInName
        fixed
        options={MINUTES.map((x) => ({ value: x, label: x }))}
        value={[MINUTES.includes(m) ? m : "00"]}
        onChange={([v]) => onChange(`${h}:${v}`)}
      />
    </div>
  );
}

export function Notifications() {
  const toast = useToast();
  const [state, setState] = useState<State>();
  const [draft, setDraft] = useState<NotifySettings>();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [busy, setBusy] = useState("");
  const [permission, setPermission] = useState<string>("default");
  const apply = useCallback((s: State) => {
    setState(s);
    setDraft(s.settings);
    window.dispatchEvent(new Event("studio:notifications"));
  }, []);
  useEffect(() => {
    let live = true;
    fetch("/api/studio/notifications", { cache: "no-store" })
      .then((r) => readJson<State>(r))
      .then((s) => {
        if (!live) return;
        setState(s);
        setDraft(s.settings);
        if (typeof Notification !== "undefined") setPermission(Notification.permission);
      })
      .catch(() => toast("Could not load notifications", { tone: "error" }));
    return () => {
      live = false;
    };
  }, [toast]);

  async function act(name: string, body: Record<string, unknown>, done?: string) {
    setBusy(name);
    try {
      const s = await post<State>("/api/studio/notifications", body);
      apply(s);
      if (done) toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }
  const dirty = useMemo(() => !!state && !!draft && JSON.stringify(state.settings) !== JSON.stringify(draft), [state, draft]);
  const items = state?.items.filter((i) => filter === "all" || !i.read_at) ?? [];
  const zones = useMemo(() => {
    const list = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return [{ value: "", label: `Same as sending settings (${state?.timezone ?? "…"})` }, ...list.map((z) => ({ value: z, label: z }))];
  }, [state?.timezone]);
  const set = (patch: Partial<NotifySettings>) => draft && setDraft({ ...draft, ...patch });
  const setFlag = (type: NotifyType, ch: NotifyChannel, v: boolean) => draft && setDraft({ ...draft, types: { ...draft.types, [type]: { ...draft.types[type], [ch]: v } } });

  async function askBrowser() {
    if (typeof Notification === "undefined") return toast("This browser does not support notifications", { tone: "error" });
    const p = await Notification.requestPermission();
    setPermission(p);
    toast(p === "granted" ? "Browser notifications allowed" : "Browser notifications were not allowed");
  }

  return (
    <div className="st-page">
      <PageHead title="Notifications" sub="Alerts for you, the owner. Nothing here is ever sent to a lead." />
      {state?.quiet && (
        <div className="mg-banner" data-tone="warn" role="status">
          <BellOff size={18} aria-hidden="true" />
          <span>Quiet hours are on right now: email, Telegram and browser alerts are held until they end. They still appear below.</span>
        </div>
      )}

      <section className="mg-section" aria-labelledby="nt-centre">
        <div className="mg-bar">
          <h2 id="nt-centre">Centre {state && state.unread > 0 && <span className="nt-count" aria-label={`${state.unread} unread`}>{state.unread}</span>}</h2>
          <span className="mg-grow" />
          <div className="mg-tabs" role="group" aria-label="Show">
            <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All</button>
            <button type="button" aria-pressed={filter === "unread"} onClick={() => setFilter("unread")}>Unread</button>
          </div>
          <button type="button" className="nt-btn" disabled={!state?.unread || !!busy} onClick={() => void act("read-all", { op: "read", ids: "all" })}>
            <Check size={15} aria-hidden="true" /> Mark all read
          </button>
        </div>
        {!state ? (
          <div className="mg-skeleton" aria-busy="true" aria-label="Loading notifications" />
        ) : items.length === 0 ? (
          <Empty icon={<Bell size={22} aria-hidden="true" />} title={filter === "unread" ? "No unread notifications" : "No notifications yet"}>
            Alerts appear here when a pitch is opened, a reply arrives, a follow-up is due, a send fails or a cap is reached.
          </Empty>
        ) : (
          <ul className="nt-list" aria-label="Notifications">
            {items.map((n) => (
              <li key={n.id} className="nt-item" data-unread={!n.read_at || undefined} data-type={n.type}>
                <div className="nt-main">
                  <strong>{n.title}</strong>
                  <p>{n.body}</p>
                  <small>
                    <time dateTime={n.ts}>{ago(n.ts)}</time>
                    {" · "}
                    <Link href={n.link} onClick={() => !n.read_at && void act("open", { op: "read", ids: [n.id] })}>
                      Open
                    </Link>
                  </small>
                </div>
                <button
                  type="button"
                  className="nt-btn"
                  disabled={!!busy}
                  aria-label={`${n.read_at ? "Mark unread" : "Mark read"}: ${n.title}`}
                  onClick={() => void act("toggle", { op: n.read_at ? "unread" : "read", ids: [n.id] })}
                >
                  {n.read_at ? "Mark unread" : "Mark read"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {draft && state && (
        <>
          <section className="mg-section" aria-labelledby="nt-types">
            <h2 id="nt-types">What to be told about, and where</h2>
            <p className="st-sub">Alert titles are fixed words (for example “Reply received”). They never contain email addresses or phone numbers.</p>
            <div className="an-table-wrap">
              <table className="mg-table nt-matrix">
                <thead>
                  <tr>
                    <th scope="col">Alert</th>
                    {COLUMNS.map((c) => (
                      <th key={c.key} scope="col">{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {TYPES.filter((t) => t !== "digest").map((t) => (
                    <tr key={t}>
                      <th scope="row">
                        {LABELS[t].label}
                        <small>{LABELS[t].hint}</small>
                      </th>
                      {COLUMNS.map((c) => (
                        <td key={c.key}>
                          <Switch label={`${LABELS[t].label} · ${c.label}`} checked={draft.types[t][c.key]} onChange={(v) => setFlag(t, c.key, v)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mg-section" aria-labelledby="nt-channels">
            <h2 id="nt-channels">Where alerts go</h2>
            <div className="nt-grid">
              <label className="nt-field">
                Alert email address (yours)
                <input type="email" value={draft.email} maxLength={254} placeholder="you@yourdomain.com" onChange={(e) => set({ email: e.target.value })} />
                <small>
                  Email alerts go through the email provider in Settings. It is currently in {state.capabilities.emailMode === "live" ? "live mode, so they are delivered" : "mock mode, so they are only written to the local test outbox"}.
                </small>
              </label>
              <label className="nt-field">
                Telegram chat id
                <input inputMode="numeric" value={draft.telegramChatId} maxLength={34} placeholder="123456789" onChange={(e) => set({ telegramChatId: e.target.value })} />
                <small>
                  {state.capabilities.telegramToken ? "Bot token found on the server." : "The bot token is read from the TELEGRAM_BOT_TOKEN environment variable, which is not set, so Telegram alerts are skipped."}
                </small>
              </label>
              <div className="nt-field">
                Browser notifications
                <button type="button" className="nt-btn" onClick={() => void askBrowser()} disabled={permission === "granted" || permission === "denied"}>
                  {permission === "granted" ? "Allowed in this browser" : permission === "denied" ? "Blocked in browser settings" : "Allow in this browser"}
                </button>
                <small>Shown only while a Studio tab is open.</small>
              </div>
            </div>
          </section>

          <section className="mg-section" aria-labelledby="nt-quiet">
            <h2 id="nt-quiet">Quiet hours and time zone</h2>
            <div className="nt-grid">
              <div className="nt-field">
                Quiet hours
                <Switch label="Quiet hours" checked={draft.quietEnabled} onChange={(v) => set({ quietEnabled: v })} />
                <small>Email, Telegram and browser alerts wait until quiet hours end (and are dropped if older than 12 hours). The in-app centre always updates.</small>
              </div>
              <div className="nt-field">
                From
                <TimeField label="Quiet from" value={draft.quietStart} onChange={(v) => set({ quietStart: v })} />
              </div>
              <div className="nt-field">
                Until
                <TimeField label="Quiet until" value={draft.quietEnd} onChange={(v) => set({ quietEnd: v })} />
              </div>
              <div className="nt-field">
                Time zone
                <Select label="Time zone" valueInName fixed options={zones} value={[draft.timezone]} onChange={([v]) => set({ timezone: v })} />
              </div>
            </div>
          </section>

          <section className="mg-section" aria-labelledby="nt-digest">
            <h2 id="nt-digest">Daily digest</h2>
            <p className="st-sub">Sent once a day by the worker (<span className="mg-mono">npm run studio:worker</span>): today&apos;s sends, follow-ups due, hot leads and tasks. Counts and business names only.</p>
            <div className="nt-grid">
              <div className="nt-field">
                Send a daily digest
                <Switch label="Send a daily digest" checked={draft.digest.enabled} onChange={(v) => set({ digest: { ...draft.digest, enabled: v } })} />
              </div>
              <div className="nt-field">
                At
                <TimeField label="Digest time" value={draft.digest.time} onChange={(v) => set({ digest: { ...draft.digest, time: v } })} />
              </div>
              {(["app", "email", "telegram", "browser"] as const).map((c) => (
                <div className="nt-field" key={c}>
                  {COLUMNS.find((x) => x.key === c)!.label}
                  <Switch
                    label={`Digest · ${COLUMNS.find((x) => x.key === c)!.label}`}
                    checked={draft.digest.channels[c]}
                    onChange={(v) => set({ digest: { ...draft.digest, channels: { ...draft.digest.channels, [c]: v } } })}
                  />
                </div>
              ))}
            </div>
            <p className="nt-preview"><b>Preview of today:</b> {state.digestPreview}</p>
            <p className="st-sub">{state.lastDigest ? `Last scheduled digest: ${state.lastDigest}.` : "No scheduled digest has run yet."}</p>
            <div className="mg-actions">
              <button type="button" className="nt-btn" disabled={!!busy || dirty} onClick={() => void act("digest", { op: "digest-now" }, "Digest created")}>
                Send digest now
              </button>
            </div>
          </section>

          <div className="nt-save" data-dirty={dirty || undefined}>
            <span aria-live="polite">{dirty ? "You have unsaved changes." : "Settings saved."}</span>
            <button type="button" className="nt-btn primary" disabled={!dirty || !!busy} onClick={() => void act("save", { op: "settings", settings: draft }, "Notification settings saved")}>
              {busy === "save" ? "Saving…" : "Save settings"}
            </button>
            <button type="button" className="nt-btn" disabled={!dirty || !!busy} onClick={() => setDraft(state.settings)}>
              Discard
            </button>
          </div>
        </>
      )}
    </div>
  );
}
