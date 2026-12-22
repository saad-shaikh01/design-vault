"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Info, TriangleAlert } from "lucide-react";
import type { messagesGet } from "../../../lib/studio/messaging/api";
import type { batchPlan } from "../../../lib/studio/messaging/messages";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Select } from "../select";
import { Empty, PageHead } from "../ui";
import { api, MessageCard } from "./message-card";

type Data = ReturnType<typeof messagesGet>;
const tabs = [
  { status: "draft", label: "Drafts", count: ["draft"] },
  { status: "approved,scheduled", label: "Ready to send", count: ["approved", "scheduled"] },
  { status: "sent", label: "Sent", count: ["sent"] },
  { status: "failed", label: "Failed", count: ["failed"] },
  { status: "cancelled", label: "Cancelled", count: ["cancelled"] },
];
const soon = () => {
  const d = new Date(Date.now() + 3600_000);
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function Outbox() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const ask = useAsk();
  const status = params.get("status") ?? "draft";
  const channel = params.get("channel") ?? "";
  const lead = params.get("lead") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [at, setAt] = useState(soon);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const query = new URLSearchParams({ status, page: String(page) });
  if (channel) query.set("channel", channel);
  if (lead) query.set("lead", lead);
  const qs = query.toString();

  useEffect(() => {
    let live = true;
    fetch(`${api}?${qs}`, { cache: "no-store" })
      .then((r) => readJson<Data>(r))
      .then((d) => {
        if (!live) return;
        setData(d);
        setError("");
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the outbox"));
    return () => {
      live = false;
    };
  }, [qs, tick]);
  const reload = () => setTick((n) => n + 1);
  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in patch)) next.delete("page");
    setPicked(new Set());
    const s = next.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };

  const rows = data?.messages ?? [];
  const drafts = rows.filter((m) => m.status === "draft");
  const ids = [...picked].filter((id) => drafts.some((d) => d.id === id));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const st = data?.status;
  const blocked = st && (st.ready.email.length > 0 || st.ready.whatsapp.length > 0);

  /** Shows the exact recipients and caps before a batch is approved. */
  async function batch(schedule: boolean) {
    if (!ids.length) return;
    setBusy(true);
    try {
      const plan = await post<ReturnType<typeof batchPlan>>(api, { op: "plan", ids });
      const bad = plan.items.filter((i) => i.problem);
      const good = plan.items.length - bad.length;
      if (!good) {
        toast("None of the selected messages can be sent: " + bad[0].problem, { tone: "error" });
        return;
      }
      const ok = await ask.confirm({
        title: `${schedule ? "Approve and schedule" : "Approve"} ${good} ${good === 1 ? "message" : "messages"}?`,
        confirm: schedule ? "Approve and schedule" : "Approve",
        body: (
          <div className="mg-plan">
            <p>
              {schedule
                ? `They become scheduled for ${new Date(at).toLocaleString()}. `
                : "They become approved and can be sent from the outbox. "}
              Nothing is sent by approving. Sending is a separate action{st?.mode === "live" ? ", and email goes to your real provider" : ", and the provider is in mock mode"}.
            </p>
            <strong>Recipients</strong>
            <ul>
              {plan.items.slice(0, 12).map((i) => (
                <li key={i.id} className={i.problem ? "mg-problem" : undefined}>
                  {i.name} · {i.to || "no contact"} · {i.channel}
                  {i.problem ? ` (${i.problem} — will be skipped)` : ""}
                </li>
              ))}
              {plan.items.length > 12 && <li>and {plan.items.length - 12} more</li>}
            </ul>
            <dl>
              {plan.caps
                .filter((c) => c.queued)
                .map((c) => (
                  <div key={c.channel}>
                    <dt>{c.channel === "email" ? "Email" : "WhatsApp"} daily cap</dt>
                    <dd className={c.used + c.queued > c.cap ? "mg-problem" : undefined}>
                      {c.queued} queued · {c.used} of {c.cap} sent today
                      {c.used + c.queued > c.cap ? " — over the cap, the excess waits until tomorrow" : ""}
                    </dd>
                  </div>
                ))}
            </dl>
          </div>
        ),
      });
      if (!ok) return;
      const sendable = plan.items.filter((i) => !i.problem).map((i) => i.id);
      const r = await post<{ message: string }>(
        api,
        schedule
          ? { op: "schedule", ids: sendable, at: new Date(at).toISOString() }
          : { op: "approve", ids: sendable },
      );
      toast(r.message);
      setPicked(new Set());
      reload();
      window.dispatchEvent(new Event("studio:changed"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not approve", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const dismiss = async () => {
    if (!ids.length) return;
    if (
      !(await ask.confirm({
        title: `Cancel ${ids.length} ${ids.length === 1 ? "draft" : "drafts"}?`,
        body: "They will not be sent.",
        confirm: "Cancel drafts",
        tone: "danger",
      }))
    )
      return;
    try {
      const r = await post<{ message: string }>(api, { op: "cancel", ids });
      toast(r.message);
      setPicked(new Set());
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not cancel", { tone: "error" });
    }
  };

  return (
    <div className="st-page" aria-busy={!data && !error}>
      <PageHead
        title="Outbox"
        sub="Drafts, approvals, scheduled and sent messages. Nothing leaves without your approval."
      >
        <Link className="lv-button" href="/studio/templates">
          Templates
        </Link>
      </PageHead>
      {st && (
        <div className="mg-banner" data-tone={blocked || st.mode === "live" ? "warn" : "info"} role="status">
          {blocked ? <TriangleAlert size={16} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}
          <span>
            {st.mode === "live" ? <>Email is in <strong>live mode</strong>: approved emails are delivered to real people through {st.email.provider === "resend" ? "Resend" : "SMTP"}.</> : <>Provider is in <strong>mock mode</strong>: sends are written to a local test outbox and nobody receives them.</>}
            {blocked && (
              <>
                {" "}
                Sending is blocked until {[...new Set([...st.ready.email, ...st.ready.whatsapp])].join(" and ")} {" "}
                {st.ready.email.length + st.ready.whatsapp.length > 1 ? "are" : "is"} set in{" "}
                <Link href="/studio/settings">Settings</Link>.
              </>
            )}{" "}
            Today: email {st.caps.email.used}/{st.caps.email.cap}, WhatsApp {st.caps.whatsapp.used}/{st.caps.whatsapp.cap}. Local laws on
            email and WhatsApp outreach apply to you; this is not legal advice.
          </span>
        </div>
      )}
      <div className="mg-tabs" role="group" aria-label="Message status">
        {tabs.map((t) => (
          <button key={t.status} type="button" aria-pressed={status === t.status} onClick={() => go({ status: t.status })}>
            {t.label} <em>{data ? t.count.reduce((n, k) => n + (data.counts[k] ?? 0), 0) : ""}</em>
          </button>
        ))}
      </div>
      <div className="mg-bar">
        <Select
          label="Channel"
          summary={channel ? (channel === "email" ? "Email" : "WhatsApp") : "All channels"}
          options={[
            { value: "", label: "All channels" },
            { value: "email", label: "Email" },
            { value: "whatsapp", label: "WhatsApp" },
          ]}
          value={[channel]}
          onChange={([v]) => go({ channel: v })}
        />
        {lead && (
          <button type="button" onClick={() => go({ lead: "" })}>
            Showing one lead · show all
          </button>
        )}
        <span className="mg-grow" />
        {status === "draft" && drafts.length > 0 && (
          <>
            <label className="mg-check" style={{ margin: 0 }}>
              <input
                type="checkbox"
                aria-label="Select all drafts on this page"
                checked={ids.length === drafts.length}
                onChange={(e) => setPicked(new Set(e.target.checked ? drafts.map((d) => d.id) : []))}
              />
              <span>{ids.length ? `${ids.length} selected` : "Select all"}</span>
            </label>
            <button type="button" className="primary" disabled={!ids.length || busy} onClick={() => void batch(false)}>
              Approve…
            </button>
            <input
              type="datetime-local"
              aria-label="Schedule time for the selected drafts"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              style={{ width: "auto" }}
            />
            <button type="button" disabled={!ids.length || busy || !at} onClick={() => void batch(true)}>
              Approve and schedule…
            </button>
            <button type="button" className="mg-danger" disabled={!ids.length || busy} onClick={() => void dismiss()}>
              Cancel selected
            </button>
          </>
        )}
      </div>
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load the outbox</strong>
          <span>{error}</span>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="mg-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : rows.length === 0 ? (
        <Empty title={emptyTitle[status] ?? "Nothing here"}>
          {status === "draft" ? (
            <>
              Create a draft from a lead&apos;s Outreach tab, or select leads in the <Link href="/studio/leads">lead list</Link> and
              choose Generate drafts.
            </>
          ) : (
            "Messages in this state will appear here."
          )}
        </Empty>
      ) : (
        <ul className="mg-list" aria-label={`${tabs.find((t) => t.status === status)?.label ?? "Messages"}`}>
          {rows.map((m) => (
            <MessageCard
              key={m.id}
              m={m}
              changed={reload}
              selected={picked.has(m.id)}
              onSelect={(on) =>
                setPicked((p) => {
                  const n = new Set(p);
                  if (on) n.add(m.id);
                  else n.delete(m.id);
                  return n;
                })
              }
            />
          ))}
        </ul>
      )}
      {data && pages > 1 && (
        <nav className="mg-pager" aria-label="Pages">
          <button type="button" disabled={page <= 1} onClick={() => go({ page: String(page - 1) })}>
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => go({ page: String(page + 1) })}>
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
const emptyTitle: Record<string, string> = {
  draft: "No drafts waiting",
  "approved,scheduled": "Nothing ready to send",
  sent: "Nothing sent yet",
  failed: "No failed messages",
  cancelled: "No cancelled messages",
};
