"use client";
import { useEffect, useState } from "react";
import type { Lead } from "../../../lib/studio/model";
import { readJson } from "../client";
import { useToast } from "../toast";
import { PageHead } from "../ui";

function Metrics({ leads }: { leads: Lead[] }) {
  return (
    <div className="metrics">
      {[
        ["Businesses", leads.length],
        ["Demos", leads.filter((l) => l.demo).length],
        ["Pitches sent", leads.reduce((n, l) => n + l.sent, 0)],
        ["Won", leads.filter((l) => ["Won", "Delivered"].includes(l.stage)).length],
      ].map(([label, n]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>{n}</strong>
        </div>
      ))}
    </div>
  );
}

export function Analytics() {
  const toast = useToast();
  const [leads, set] = useState<Lead[]>();
  useEffect(() => {
    let live = true;
    fetch("/api/studio", { cache: "no-store" })
      .then((r) => readJson<{ leads: Lead[] }>(r))
      .then((v) => live && set(v.leads))
      .catch(() => toast("Could not load analytics", { tone: "error" }));
    return () => {
      live = false;
    };
  }, [toast]);
  return (
    <div className="st-page">
      <PageHead title="Analytics" sub="Pipeline totals and where leads come from." />
      {!leads ? (
        <p>Loading…</p>
      ) : (
        <>
          <Metrics leads={leads} />
          <div className="split">
            {["Industry", "Reference", "Channel", "City"].map((group) => {
              const buckets = new Map<string, Lead[]>();
              for (const l of leads) {
                const k =
                  (group === "Industry"
                    ? l.profile.industry
                    : group === "Reference"
                      ? l.share?.demo.reference || l.demo?.reference
                      : group === "Channel"
                        ? l.channel
                        : l.profile.city) || "Unassigned";
                buckets.set(k, [...(buckets.get(k) || []), l]);
              }
              return (
                <section key={group}>
                  <h2>{group}</h2>
                  <p>Leads / Contacted / Won</p>
                  {[...buckets].map(([k, v]) => (
                    <div className="line" key={k}>
                      <b>{k}</b>
                      <span>
                        {v.length} / {v.filter((l) => l.sent).length} /{" "}
                        {v.filter((l) => ["Won", "Delivered"].includes(l.stage)).length}
                      </span>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
          <section>
            <h2>Current published proposals</h2>
            <p>
              Recorded payments · USD{" "}
              {leads
                .reduce((n, l) => n + (l.paid && l.share ? l.share.offer.price : 0), 0)
                .toLocaleString()}{" "}
              · Pitch loads {leads.reduce((n, l) => n + l.views, 0)} · Homepage
              loads including embeds {leads.reduce((n, l) => n + l.opens, 0)}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
