"use client";
import { useEffect, useState } from "react";
import type { Roi, RoiGroup } from "../../../lib/studio/crm/roi";
import { readJson } from "../client";
import { useToast } from "../toast";
import { Empty, PageHead } from "../ui";
import "../analytics/analytics.css";
import "../crm/crm.css";

const RANGES = [
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
  ["all", "All time"],
] as const;
const GROUPS: { value: RoiGroup; label: string }[] = [
  { value: "source", label: "Source" },
  { value: "industry", label: "Industry" },
  { value: "city", label: "City" },
  { value: "template", label: "Template" },
  { value: "sequence", label: "Sequence" },
];
const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0)}%`);
const money = (n: number) => (n ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : "—");

export function Sources() {
  const toast = useToast();
  const [range, setRange] = useState("all");
  const [group, setGroup] = useState<RoiGroup>("source");
  const [data, setData] = useState<Roi>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/studio/crm?part=roi&range=" + range, { cache: "no-store" })
      .then((r) => readJson<Roi>(r))
      .then((d) => live && (setData(d), setFailed(false)))
      .catch(() => {
        if (!live) return;
        setFailed(true);
        toast("Could not load lead sources", { tone: "error" });
      });
    return () => {
      live = false;
    };
  }, [range, toast]);
  const rows = data?.groups[group] ?? [];
  const label = GROUPS.find((g) => g.value === group)!.label;
  return (
    <div className="st-page">
      <PageHead title="Lead sources" sub="Which sources, industries, cities, templates and sequences turn into replies, meetings and revenue. Only recorded facts are counted." />
      <div className="mg-bar">
        <div className="mg-tabs" role="group" aria-label="Period">
          {RANGES.map(([v, l]) => (
            <button key={v} type="button" aria-pressed={range === v} onClick={() => setRange(v)}>
              {l}
            </button>
          ))}
        </div>
        <span className="mg-grow" />
        <a className="crm-btn" href={`/api/studio/crm?part=roi&format=csv&range=${range}&group=${group}`} download>
          Export by {label.toLowerCase()} CSV
        </a>
      </div>
      {failed && !data ? (
        <Empty title="Lead sources could not be loaded">Check your sign-in, then choose a period again.</Empty>
      ) : !data ? (
        <div className="mg-skeleton" aria-busy="true" aria-label="Loading lead sources">
          <span />
          <span />
        </div>
      ) : data.totals.leads === 0 ? (
        <Empty title="No leads in this period">Add leads and log outcomes. Rows appear as soon as there is something to count.</Empty>
      ) : (
        <>
          <div className="an-cards">
            {[
              ["Leads", data.totals.leads],
              ["Reached", data.totals.reached],
              ["Replies", data.totals.replies],
              ["Meetings", data.totals.meetings],
              ["Wins", data.totals.wins],
              ["Won revenue", money(data.totals.revenue)],
              ["Collected", money(data.totals.collected)],
            ].map(([l, n]) => (
              <div key={l}>
                <small>{l}</small>
                <strong>{n}</strong>
              </div>
            ))}
          </div>
          <div className="mg-tabs" role="group" aria-label="Group by">
            {GROUPS.map((g) => (
              <button key={g.value} type="button" aria-pressed={group === g.value} onClick={() => setGroup(g.value)}>
                {g.label}
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <Empty title={`Nothing grouped by ${label.toLowerCase()} yet`}>{group === "template" || group === "sequence" ? "Rows appear after messages are sent." : "No leads carry this detail."}</Empty>
          ) : (
            <div className="an-table-wrap">
              <table className="mg-table">
                <caption className="sr-only">Results by {label.toLowerCase()}</caption>
                <thead>
                  <tr>
                    <th scope="col">{label}</th>
                    <th scope="col">Leads</th>
                    <th scope="col">Reached</th>
                    <th scope="col">Replies</th>
                    <th scope="col">Reply rate</th>
                    <th scope="col">Meetings</th>
                    <th scope="col">Wins</th>
                    <th scope="col">Revenue</th>
                    <th scope="col">Collected</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key}>
                      <th scope="row">
                        {r.label}
                        {r.lowSample && r.reached > 0 && <span className="an-low"> low sample</span>}
                      </th>
                      <td>{r.leads}</td>
                      <td>{r.reached}</td>
                      <td>{r.replies}</td>
                      <td>{pct(r.replyRate)}</td>
                      <td>{r.meetings}</td>
                      <td>{r.wins}</td>
                      <td className="crm-rev">{money(r.revenue)}</td>
                      <td className="crm-rev">{money(r.collected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="crm-note">
            A reply is a real inbound message (auto-replies excluded). A meeting is a logged meeting, a meeting outcome on a reply, or a stage of Meeting or later. Revenue is the accepted offer price of won leads;
            collected counts those marked paid. Templates and sequences count the leads each one reached.
          </p>
        </>
      )}
    </div>
  );
}
