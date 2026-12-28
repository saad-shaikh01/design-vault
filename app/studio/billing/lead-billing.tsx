"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatMoney } from "../../../lib/studio/billing/money";
import { load, Status } from "./common";
import "./billing.css";

type Row = { id: string; title?: string; label?: string; number?: string | null; status: string; total_minor: number; currency: string; overdue?: boolean };

/** Small panel for the lead workspace rail: this lead's proposals and invoices and a link to start a proposal. */
export function LeadBilling({ leadId, name }: { leadId: string; name: string }) {
  const [d, setD] = useState<{ proposals: Row[]; invoices: Row[] }>();
  useEffect(() => {
    let live = true;
    load<{ proposals: Row[]; invoices: Row[] }>(`lead=${leadId}`)
      .then((r) => live && setD(r))
      .catch(() => live && setD({ proposals: [], invoices: [] }));
    return () => {
      live = false;
    };
  }, [leadId]);
  return (
    <section className="ws-panel" aria-labelledby="ws-billing">
      <h2 id="ws-billing">Proposals and invoices</h2>
      {d && d.proposals.length + d.invoices.length > 0 && (
        <ul className="bl-list">
          {d.proposals.map((p) => (
            <li key={p.id}>
              <Link href={`/studio/billing/proposals/${p.id}`}>{p.title || "Proposal"}</Link>
              <span>{formatMoney(p.total_minor, p.currency)} <Status value={p.status} /></span>
            </li>
          ))}
          {d.invoices.map((i) => (
            <li key={i.id}>
              <Link href={`/studio/billing/invoices/${i.id}`}>{i.number ?? "Draft"} · {i.label}</Link>
              <span>{formatMoney(i.total_minor, i.currency)} <Status value={i.status} overdue={i.overdue} /></span>
            </li>
          ))}
        </ul>
      )}
      <Link className="bl-link" href={`/studio/billing?tab=proposals&new=1&lead=${leadId}&leadName=${encodeURIComponent(name)}`}>
        New proposal
      </Link>
    </section>
  );
}
