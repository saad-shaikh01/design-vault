"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import type { revenue } from "../../../lib/studio/billing/revenue";
import type { Recurring } from "../../../lib/studio/billing/recurring";
import { formatMoney } from "../../../lib/studio/billing/money";
import { post } from "../client";
import { useToast } from "../toast";
import { Empty } from "../ui";
import { api, changed, load } from "./common";

type Data = { revenue: ReturnType<typeof revenue>; reminders: Recurring[]; recurring: Recurring[] };

export function Overview() {
  const toast = useToast();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    load<Data>("view=overview")
      .then((d) => (setData(d), setError("")))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  useEffect(reload, [reload]);
  if (error)
    return (
      <div className="st-error" role="alert">
        <strong>Could not load billing</strong>
        <span>{error}</span>
        <button type="button" onClick={reload}>Try again</button>
      </div>
    );
  if (!data)
    return (
      <div className="mg-skeleton" aria-hidden="true">
        <span />
        <span />
      </div>
    );
  const r = data.revenue;
  const rows = r.currencies.filter((c) => c.currency === r.primary || c.pipelineMinor || c.wonMinor || c.collectedMinor || c.outstandingMinor || c.monthlyRecurringMinor);
  const draft = async (id: string) => {
    try {
      const res = await post<{ message: string; id: string }>(api, { op: "recurring-invoice", id });
      toast(res.message);
      changed();
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create the invoice", { tone: "error" });
    }
  };
  return (
    <div className="bl-stack">
      {rows.map((c) => (
        <section key={c.currency} aria-label={`Revenue in ${c.currency}`} className="bl-cards">
          <Card label="Pipeline" value={formatMoney(c.pipelineMinor, c.currency)} note={`${c.pipelineCount} open proposal${c.pipelineCount === 1 ? "" : "s"}`} />
          <Card label="Won" value={formatMoney(c.wonMinor, c.currency)} note={`${c.wonCount} accepted`} />
          <Card label="Average deal" value={formatMoney(c.avgDealMinor, c.currency)} note={c.wonCount ? "per accepted proposal" : "no accepted proposals yet"} />
          <Card label="Collected" value={formatMoney(c.collectedMinor, c.currency)} note="payments you recorded" />
          <Card label="Outstanding" value={formatMoney(c.outstandingMinor, c.currency)} note={c.overdueMinor ? `${formatMoney(c.overdueMinor, c.currency)} overdue` : "nothing overdue"} tone={c.overdueMinor ? "warn" : undefined} />
          <Card label="Monthly maintenance" value={formatMoney(c.monthlyRecurringMinor, c.currency)} note="active plans" />
        </section>
      ))}
      <p className="bl-note">
        {r.daysToClose === null ? "Time to close appears after your first accepted proposal." : `Time to close: ${r.daysToClose} days from lead created to accepted (${r.daysSentToAccepted ?? "—"} days from sent). `}
        {r.declined > 0 && `${r.declined} declined. `}
        {r.expired > 0 && `${r.expired} expired. `}
        Amounts in different currencies are shown separately and never added together.
      </p>
      <section className="mg-form" aria-labelledby="bl-rem">
        <h2 id="bl-rem" className="sq-title">Maintenance reminders</h2>
        {data.reminders.length === 0 ? (
          <Empty icon={<BellRing size={20} aria-hidden="true" />} title="Nothing due">
            Monthly maintenance plans appear here on the day an invoice is due. Nothing is billed automatically.
          </Empty>
        ) : (
          <ul className="bl-list">
            {data.reminders.map((p) => (
              <li key={p.id}>
                <span>
                  <strong>{p.lead_name}</strong> · {p.description} · {formatMoney(p.amount_minor, p.currency)} · due {p.next_due}
                </span>
                <button type="button" className="primary" onClick={() => void draft(p.id)}>Create draft invoice</button>
              </li>
            ))}
          </ul>
        )}
        {data.recurring.filter((p) => p.active).length > 0 && (
          <p className="bl-note">{data.recurring.filter((p) => p.active).length} active maintenance plan(s). Next due: {data.recurring.filter((p) => p.active)[0].next_due}.</p>
        )}
      </section>
      <p className="bl-note">
        <Link href="/studio/billing?tab=proposals&new=1">Start a proposal</Link> · <Link href="/studio/billing?tab=settings">Billing settings</Link>
      </p>
    </div>
  );
}
function Card({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "warn" }) {
  return (
    <div className="bl-card" data-tone={tone}>
      <small>{label}</small>
      <strong>{value}</strong>
      <span>{note}</span>
    </div>
  );
}
