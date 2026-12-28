"use client";
import { useEffect, useState } from "react";
import { readJson } from "../client";
import { useToast } from "../toast";
import { Empty, PageHead } from "../ui";
import type { Analytics as Data, Group, GroupRow, Range } from "../../../lib/studio/analytics/metrics";
import "./analytics.css";

const RANGES: { value: Range; label: string }[] = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "all", label: "All time" },
];
const GROUPS: { value: Group; label: string; column: string }[] = [
  { value: "sequence", label: "Sequence", column: "Sequence" },
  { value: "template", label: "Template", column: "Template" },
  { value: "industry", label: "Industry", column: "Industry" },
  { value: "channel", label: "Channel", column: "Channel" },
];
const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0)}%`);

export function Analytics() {
  const toast = useToast();
  const [range, setRange] = useState<Range>("30");
  const [group, setGroup] = useState<Group>("sequence");
  const [data, setData] = useState<Data>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/studio/analytics?range=${range}`, { cache: "no-store" })
      .then((res) => readJson<Data>(res))
      .then((v) => live && setData(v))
      .catch(() => {
        if (!live) return;
        setFailed(true);
        toast("Could not load analytics", { tone: "error" });
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [range, toast]);
  const choose = (r: Range) => {
    if (r === range) return;
    setLoading(true);
    setFailed(false);
    setRange(r);
  };

  const empty = data && data.totals.leads === 0 && data.totals.sent === 0;
  const rows: GroupRow[] = data?.groups[group] ?? [];
  const top = Math.max(1, ...(data?.funnel.map((f) => f.count) ?? [1]));
  const label = GROUPS.find((g) => g.value === group)!;
  return (
    <div className="st-page">
      <PageHead title="Analytics" sub="Counted from your leads, sent messages and logged replies. Nothing is estimated." />
      <div className="mg-bar">
        <div className="mg-tabs" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.value} type="button" aria-pressed={range === r.value} onClick={() => choose(r.value)}>
              {r.label}
            </button>
          ))}
        </div>
        <span className="mg-grow" />
        <div className="an-actions">
          <a href={`/api/studio/analytics?range=${range}&format=csv&part=funnel`} download>
            Export funnel CSV
          </a>
          <a href={`/api/studio/analytics?range=${range}&format=csv&part=${group}`} download>
            Export by {label.value} CSV
          </a>
        </div>
      </div>
      {failed && !data ? (
        <Empty title="Analytics could not be loaded">Check your sign-in, then choose a period again to retry.</Empty>
      ) : !data ? (
        <div className="mg-skeleton" aria-busy="true" aria-label="Loading analytics">
          <span />
          <span />
        </div>
      ) : empty ? (
        <Empty title="No data in this period">Add leads and send or log messages. Rates appear once there is something to count.</Empty>
      ) : (
        <div className={loading ? "an-loading" : undefined} aria-busy={loading} aria-live="polite">
          <div className="an-cards">
            {[
              ["Leads", data.totals.leads],
              ["Messages sent", data.totals.sent],
              ["Leads reached", data.totals.reached],
              ["Replied", data.totals.replied],
              ["Meetings", data.totals.meetings],
              ["Won", data.totals.won],
            ].map(([l, n]) => (
              <div key={l}>
                <small>{l}</small>
                <strong>{n}</strong>
              </div>
            ))}
          </div>

          <section className="mg-section" aria-labelledby="an-funnel">
            <h2 id="an-funnel">Funnel</h2>
            <p>{range === "all" ? "All leads" : `Leads added in the last ${range} days`}, by the furthest point reached. {data.totals.lost} lost.</p>
            <ol className="an-funnel">
              {data.funnel.map((f) => (
                <li key={f.key}>
                  <span>{f.label}</span>
                  <span className="an-track" role="img" aria-label={`${f.label}: ${f.count} of ${data.funnel[0].count} leads`}>
                    <span className="an-fill" style={{ width: `${(f.count / top) * 100}%` }} />
                  </span>
                  <span className="an-num">
                    <b>{f.count}</b>
                    {f.ofPrevious === null ? "" : `${pct(f.ofPrevious)} of previous`}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="mg-section" aria-labelledby="an-rates">
            <h2 id="an-rates">Send, reply and meeting rates</h2>
            <p>
              {range === "all" ? "All sends" : `Messages sent in the last ${range} days`}. A rate is leads who replied (or reached a meeting) divided by leads
              reached, so one lead answering twice counts once.
            </p>
            <div className="mg-tabs" role="group" aria-label="Group by">
              {GROUPS.map((g) => (
                <button key={g.value} type="button" aria-pressed={group === g.value} onClick={() => setGroup(g.value)}>
                  {g.label}
                </button>
              ))}
            </div>
            {rows.length ? (
              <div className="an-table-wrap">
                <table className="mg-table">
                  <thead>
                    <tr>
                      <th>{label.column}</th>
                      <th>Sent</th>
                      <th>Reached</th>
                      <th>Replied</th>
                      <th>Reply rate</th>
                      <th>Meetings</th>
                      <th>Meeting rate</th>
                      <th>Bounced</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key || r.label}>
                        <td>
                          {r.label}
                          {r.lowSample && <div className="an-low">Fewer than 10 leads: treat as anecdotal</div>}
                        </td>
                        <td>{r.sent}</td>
                        <td>{r.reached}</td>
                        <td>{r.replied}</td>
                        <td>{pct(r.replyRate)}</td>
                        <td>{r.meetings}</td>
                        <td>{pct(r.meetingRate)}</td>
                        <td>{r.bounced}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="dq-empty">No messages were sent in this period.</p>
            )}
          </section>

          <p className="an-recon" data-ok={data.reconciliation.matches} data-testid="reconciliation">
            {data.reconciliation.matches
              ? `Checked: ${data.reconciliation.messagesSent} sent messages match the ${data.reconciliation.logSent} “sent” entries in the send log.`
              : `Mismatch: ${data.reconciliation.messagesSent} sent messages but ${data.reconciliation.logSent} “sent” entries in the send log. Older data or manual edits can cause this.`}
            {data.reconciliation.viaMock > 0 && ` ${data.reconciliation.viaMock} of them went through the mock provider (nothing was delivered).`}
          </p>
        </div>
      )}
    </div>
  );
}
