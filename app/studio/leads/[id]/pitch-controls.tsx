"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import "./pitch-controls.css";
import { readJson } from "../../client";
import { useAsk } from "../../dialog";
import { useToast } from "../../toast";
import type { Lead } from "../../../../lib/studio/model";
import type { PitchSummary } from "../../../../lib/studio/pitch/events";
import type { Deploy } from "../../../../lib/studio/pitch/demo";

type State = {
  active: boolean;
  expires: number;
  tracking: boolean;
  stats?: PitchSummary;
  alerts: { id: number; ts: string; kind: string; text: string; read_at: string | null }[];
  password: boolean;
  video: { url: string; name: string; size: number; uploaded: boolean };
  settings: { booking: string; demoDays: number };
  hosting: { provider: string };
  demos: Deploy[];
};
const url = "/api/studio/pitch";
const names: Record<string, string> = {
  intro: "Introduction",
  findings: "What we noticed",
  compare: "Before and after",
  video: "Walkthrough video",
  proposal: "Proposal",
};
const when = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");
const mb = (n: number) => (n / 1048576).toFixed(1) + " MB";

/** Link controls, prospect activity, booking, walkthrough video and hosted demos for one lead's pitch. */
export function PitchControls({ l, reload }: { l: Lead; reload: () => void }) {
  const ask = useAsk();
  const toast = useToast();
  const [s, setS] = useState<State>();
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () => fetch(`${url}?lead=${l.id}`, { cache: "no-store" }).then((r) => readJson<State>(r)),
    [l.id],
  );
  useEffect(() => {
    let live = true;
    load()
      .then((v) => live && setS(v))
      .catch((e) => live && setProblem(e instanceof Error ? e.message : "Could not load pitch controls"));
    return () => {
      live = false;
    };
  }, [load, l.version, l.share?.token]);

  async function act(op: string, body: Record<string, unknown> = {}, done = "Saved", refresh = false) {
    setBusy(op);
    setProblem("");
    try {
      const next = await readJson<State>(
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ op, id: l.id, ...body }),
        }),
      );
      setS(next);
      toast(done);
      if (refresh) reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy("");
    }
  }
  const submit = (op: string, done: string, refresh = false) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget));
    void act(op, v, done, refresh);
  };
  async function upload(f: File) {
    setBusy("video");
    setProblem("");
    try {
      const form = new FormData();
      form.set("id", l.id);
      form.set("video", f);
      setS(await readJson<State>(await fetch(url, { method: "POST", body: form })));
      toast("Video uploaded");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy("");
      if (file.current) file.current.value = "";
    }
  }

  if (!s) return problem ? <p role="alert" className="pc-error">{problem}</p> : <p aria-busy="true">Loading pitch controls…</p>;
  const st = s.stats;
  const unread = s.alerts.filter((a) => !a.read_at).length;
  return (
    <div className="pc-wrap" aria-busy={!!busy}>
      {problem && (
        <p role="alert" className="pc-error">
          {problem}
        </p>
      )}
      <section aria-labelledby="pc-activity">
        <h2 id="pc-activity">Prospect activity</h2>
        {!l.share ? (
          <p>Publish a link to see when the prospect opens it.</p>
        ) : !s.tracking ? (
          <p>Counting is off for this link. Publish again with “Count page loads” to see opens, sections and time on page.</p>
        ) : (
          <>
            <dl className="pc-stats">
              <div>
                <dt>Page opens</dt>
                <dd>{st?.opens ?? 0}</dd>
              </div>
              <div>
                <dt>Repeat opens</dt>
                <dd>{st?.repeatOpens ?? 0}</dd>
              </div>
              <div>
                <dt>First opened</dt>
                <dd style={{ fontSize: 14 }}>{when(st?.firstOpen ?? "")}</dd>
              </div>
              <div>
                <dt>Last opened</dt>
                <dd style={{ fontSize: 14 }}>{when(st?.lastOpen ?? "")}</dd>
              </div>
              <div>
                <dt>Average time on page</dt>
                <dd>{st?.avgSeconds ? `${Math.floor(st.avgSeconds / 60)}m ${st.avgSeconds % 60}s` : "—"}</dd>
              </div>
            </dl>
            <p className="pc-note">
              {st?.label} Link previews, crawlers and refreshes within a minute are ignored.
            </p>
            <h3>Sections viewed</h3>
            <ul className="pc-sections" aria-label="Sections viewed by the prospect">
              {st?.sections.map((x) => (
                <li key={x.section} data-seen={x.views > 0}>
                  {names[x.section] ?? x.section} · {x.views}
                </li>
              ))}
            </ul>
            <div className="line">
              <h3>Alerts</h3>
              {unread > 0 && (
                <button type="button" disabled={!!busy} onClick={() => void act("read-alerts", {}, "Marked as read")}>
                  Mark {unread} as read
                </button>
              )}
            </div>
            {s.alerts.length ? (
              <ul className="pc-alerts">
                {s.alerts.slice(0, 8).map((a) => (
                  <li key={a.id} data-unread={!a.read_at}>
                    <time dateTime={a.ts}>{when(a.ts)}</time>
                    <span>{a.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pc-note">No opens yet.</p>
            )}
          </>
        )}
      </section>

      {l.share && (
        <section aria-labelledby="pc-link">
          <h2 id="pc-link">Link controls</h2>
          <form className="pc-row" onSubmit={submit("expiry", "Expiry updated", true)}>
            <label>
              Expires in · days from today
              <input name="days" type="number" min={1} max={90} defaultValue={14} required />
            </label>
            <button disabled={!s.active || !!busy}>Set expiry</button>
          </form>
          <p className="pc-note">Currently {s.active ? "active until " + new Date(s.expires).toLocaleDateString() : "closed"}. Revoke closes the link at once.</p>
          <form className="pc-row" onSubmit={submit("password", s.password ? "Password changed" : "Password set")}>
            <label>
              {s.password ? "New password" : "Password for the link"}
              <input name="password" type="password" autoComplete="new-password" minLength={6} maxLength={100} required />
            </label>
            <button disabled={!!busy}>{s.password ? "Change password" : "Require password"}</button>
            {s.password && (
              <button type="button" disabled={!!busy} onClick={() => void act("password", { password: "" }, "Password removed")}>
                Remove password
              </button>
            )}
          </form>
          <p className="pc-note">
            Send the password through a different channel than the link. Five wrong tries lock the link for ten minutes.
            The prospect&apos;s Accept and Request changes actions appear in the activity timeline.
          </p>
        </section>
      )}

      <section aria-labelledby="pc-book">
        <h2 id="pc-book">Booking and walkthrough</h2>
        <form className="pc-row" onSubmit={submit("settings", "Calendar link saved")}>
          <label>
            Default calendar link · Cal.com, Calendly or Google appointment page
            <input name="booking" type="url" defaultValue={s.settings.booking} placeholder="https://cal.com/you/intro" />
          </label>
          <button disabled={!!busy}>Save calendar link</button>
        </form>
        <p className="pc-note">Shown as the main button on every pitch. A meeting URL entered when publishing wins over this default.</p>
        <h3>Walkthrough video</h3>
        {s.video.uploaded || s.video.url ? (
          <div className="line">
            <span>{s.video.uploaded ? `${s.video.name} · ${mb(s.video.size)}` : s.video.url}</span>
            <button type="button" disabled={!!busy} onClick={() => void act("video-remove", {}, "Video removed")}>
              Remove video
            </button>
          </div>
        ) : (
          <p className="pc-note">No video yet.</p>
        )}
        <label className="upload">
          Upload MP4 or WebM · up to 25 MB
          <input
            ref={file}
            type="file"
            accept="video/mp4,video/webm"
            disabled={!!busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
          />
        </label>
        <form className="pc-row" onSubmit={submit("video-url", "Video link saved")}>
          <label>
            Or an external video link
            <input name="url" type="url" required placeholder="https://www.loom.com/share/…" />
          </label>
          <button disabled={!!busy}>Use link</button>
        </form>
      </section>

      <section aria-labelledby="pc-demo">
        <h2 id="pc-demo">Hosted demo</h2>
        <p className="pc-note">
          Publishes the website concept as a separate private page that expires and is hidden from search engines. Provider:{" "}
          <strong>{s.hosting.provider === "local" ? "this Studio (local files, nothing is uploaded elsewhere)" : s.hosting.provider}</strong>. The build stops if it
          contains reviews, ratings, awards, prices or guarantees that are not in the business profile.
        </p>
        <form className="pc-row" onSubmit={submit("demo-publish", "Demo published")}>
          <label>
            Demo lifetime · days
            <input name="days" type="number" min={1} max={90} defaultValue={s.settings.demoDays} required />
          </label>
          <button className="primary" disabled={!s.active || !l.demo || !!busy}>
            {busy === "demo-publish" ? "Building…" : "Publish demo"}
          </button>
        </form>
        {!s.active && <p className="pc-note">Publish a pitch link first.</p>}
        {s.demos.length > 0 && (
          <ul className="pc-demos" aria-label="Hosted demos">
            {s.demos.map((d) => (
              <li key={d.id}>
                <span>
                  <span className="pc-badge" data-status={d.status}>
                    {d.status}
                  </span>{" "}
                  {d.status === "live" ? (
                    <a href={d.url} target="_blank" rel="noreferrer">
                      {d.url} ↗
                    </a>
                  ) : (
                    d.url
                  )}
                  <br />
                  <small>
                    {d.files} files · {mb(d.bytes)} · until {new Date(d.expires_at).toLocaleDateString()}
                  </small>
                </span>
                {d.status === "live" && (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={async () => {
                      if (
                        await ask.confirm({
                          title: "Revoke this demo?",
                          body: "The demo address stops working immediately.",
                          confirm: "Revoke demo",
                          tone: "danger",
                        })
                      )
                        void act("demo-revoke", { demoId: d.id }, "Demo revoked");
                    }}
                  >
                    Revoke demo
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
