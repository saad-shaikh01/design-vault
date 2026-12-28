"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Info, MessageSquareReply, TriangleAlert } from "lucide-react";
import type { inboxGet, InboxRow, ThreadItem } from "../../../lib/studio/inbox/api";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Select } from "../select";
import { Empty, PageHead } from "../ui";
import { useSendMode, useWhatsappMode } from "../mode";
import { LogReply } from "./log-reply";
import { Sources } from "./sources";
import { api, outcomes } from "./shared";
import "./inbox.css";

type Data = ReturnType<typeof inboxGet>;
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const channelName = (c: string) => (c === "email" ? "Email" : "WhatsApp");

export function Inbox() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab") === "answered" ? "answered" : params.get("tab") === "unmatched" ? "unmatched" : "needs";
  const channel = params.get("channel") ?? "";
  const lead = params.get("lead") ?? "";
  const selected = params.get("reply") ?? "";
  const logFor = params.get("log") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [logging, setLogging] = useState(!!logFor);
  const query = new URLSearchParams({ tab, page: String(page) });
  if (channel) query.set("channel", channel);
  if (lead) query.set("lead", lead);
  if (selected) query.set("reply", selected);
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
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the inbox"));
    return () => {
      live = false;
    };
  }, [qs, tick]);
  // new replies arrive from webhooks and the mailbox reader while the page is open
  useEffect(() => {
    const t = setInterval(() => !document.hidden && setTick((n) => n + 1), 20000);
    return () => clearInterval(t);
  }, []);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in patch)) next.delete("page");
    const s = next.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const thread = data?.thread && data.thread.reply.id === selected ? data.thread : null;

  return (
    <div className="st-page" aria-busy={!data && !error}>
      <PageHead title="Inbox" sub="Replies from email and WhatsApp, in one place. Answer them here or mark them handled.">
        <button type="button" className="primary" onClick={() => setLogging(true)}>
          <MessageSquareReply size={15} aria-hidden="true" /> Log a reply
        </button>
      </PageHead>
      <div className="mg-tabs" role="group" aria-label="Inbox view">
        {(
          [
            ["needs", "Needs an answer"],
            ["answered", "Answered"],
            ["unmatched", "Unmatched"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => go({ tab: k === "needs" ? "" : k, reply: "" })}>
            {label} <em>{data ? data.counts[k] : ""}</em>
          </button>
        ))}
      </div>
      <div className="mg-bar">
        <Select
          label="Channel"
          summary={channel ? channelName(channel) : "All channels"}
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
      </div>
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load the inbox</strong>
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
      ) : tab === "unmatched" ? (
        <Unmatched data={data} reload={reload} />
      ) : (
        <div className="ib-split" data-open={!!thread}>
          <div className="ib-list">
            {data.rows.length === 0 ? (
              <Empty title={tab === "needs" ? "No replies waiting" : "Nothing answered yet"}>
                {tab === "needs"
                  ? "Replies arrive from your connected sources or when you log one. Opt-outs, bounces and out-of-office notes are handled for you."
                  : "Replies you answer or mark as handled show up here."}
              </Empty>
            ) : (
              <ul aria-label={tab === "needs" ? "Replies that need an answer" : "Answered replies"}>
                {data.rows.map((r) => (
                  <Row key={r.id} r={r} labels={data.labels} active={r.id === selected} onOpen={() => go({ reply: r.id })} />
                ))}
              </ul>
            )}
            {pages > 1 && (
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
          <div className="ib-detail">
            {thread ? (
              <Detail key={thread.reply.id} thread={thread} labels={data.labels} changed={reload} close={() => go({ reply: "" })} />
            ) : (
              <div className="ib-placeholder">
                <Info size={18} aria-hidden="true" />
                <span>Choose a reply to read the conversation and answer it.</span>
              </div>
            )}
          </div>
        </div>
      )}
      {data && <Sources sources={data.sources} changed={reload} />}
      {logging && (
        <LogReply
          leadId={logFor}
          onClose={() => {
            setLogging(false);
            if (logFor) go({ log: "" });
          }}
          onLogged={(id) => {
            setLogging(false);
            go({ tab: "", reply: id, log: "" });
            reload();
            window.dispatchEvent(new Event("studio:changed"));
          }}
        />
      )}
    </div>
  );
}

function Row({ r, labels, active, onOpen }: { r: InboxRow; labels: Data["labels"]; active: boolean; onOpen: () => void }) {
  const label = r.classification ? labels[r.classification] : "Reply";
  return (
    <li>
      <button type="button" className="ib-row" aria-current={active ? "true" : undefined} data-flag={r.optout_flag ? "optout" : undefined} onClick={onOpen}>
        <span className="ib-row-top">
          <strong>{r.name}</strong>
          <span className="mg-chip">{channelName(r.channel)}</span>
          <span className="ib-label" data-label={r.optout_flag ? "opt_out" : (r.classification ?? "other")}>
            {r.optout_flag ? "Possible opt-out" : label}
          </span>
          <time dateTime={r.created_at}>{when(r.created_at)}</time>
        </span>
        <span className="ib-snippet">{r.body.replace(/\s+/g, " ").slice(0, 140) || "(no text)"}</span>
      </button>
    </li>
  );
}

function Unmatched({ data, reload }: { data: Data; reload: () => void }) {
  const toast = useToast();
  if (!data.unmatched.length)
    return (
      <Empty title="Nothing unmatched">
        Messages from people who are not in your lead list land here, so nothing is lost. Add them as a lead or dismiss them.
      </Empty>
    );
  return (
    <ul className="ib-unmatched" aria-label="Messages that match no lead">
      {data.unmatched.map((u) => (
        <li key={u.id} className="mg-card">
          <div className="mg-head">
            <strong>{u.from_addr || "Unknown sender"}</strong>
            <span className="mg-chip">{channelName(u.channel)}</span>
            <time className="mg-time" dateTime={u.ts}>
              {when(u.ts)}
            </time>
          </div>
          {u.subject && <p className="ib-subject">{u.subject}</p>}
          <p className="ib-text">{u.body || "(no text)"}</p>
          <div className="mg-bar">
            <Link className="lv-button" href="/studio/add">
              Add as a lead
            </Link>
            <button
              type="button"
              onClick={async () => {
                try {
                  await post(api, { op: "dismiss-unmatched", id: u.id });
                  reload();
                } catch (e) {
                  toast(e instanceof Error ? e.message : "Could not dismiss", { tone: "error" });
                }
              }}
            >
              Dismiss
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Detail({
  thread,
  labels,
  changed,
  close,
}: {
  thread: NonNullable<Data["thread"]>;
  labels: Data["labels"];
  changed: () => void;
  close: () => void;
}) {
  const { reply, items } = thread;
  const toast = useToast();
  const ask = useAsk();
  const sendMode = useSendMode();
  const waMode = useWhatsappMode();
  const [text, setText] = useState("");
  const [outcome, setOutcome] = useState("none");
  const [busy, setBusy] = useState(false);
  const [wa, setWa] = useState<{ url: string; messageId: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const done = reply.status === "answered";
  const flagged = !!reply.optout_flag && !reply.suppressed;
  const mock = reply.channel === "email" ? sendMode === "mock" : waMode === "mock";

  async function run<T>(fn: () => Promise<T>, fail: string) {
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : fail, { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const refreshed = () => {
    changed();
    window.dispatchEvent(new Event("studio:changed"));
  };
  async function send() {
    if (!text.trim()) {
      area.current?.focus();
      return;
    }
    const r = await run(
      () =>
        post<{ message: string; result: { answered: boolean; messageId: string; dispatch: { ok: boolean; status?: string; url?: string; reason?: string } } }>(api, {
          op: "answer",
          replyId: reply.id,
          body: text,
          outcome,
        }),
      "Could not send the answer",
    );
    if (!r) return;
    const d = r.result.dispatch;
    if (r.result.answered) {
      toast(r.message);
      setText("");
      refreshed();
    } else if (d.ok && d.status === "awaiting_confirmation" && d.url) {
      setWa({ url: d.url, messageId: r.result.messageId });
      window.open(d.url, "_blank", "noopener,noreferrer");
      toast(r.message);
    } else toast(r.message, { tone: "error" });
  }
  async function markAnswered() {
    const r = await run(() => post<{ message: string }>(api, { op: "mark-answered", replyId: reply.id, outcome }), "Could not update the reply");
    if (r) {
      toast(r.message);
      refreshed();
    }
  }
  async function suppress() {
    const ok = await ask.confirm({
      title: `Suppress ${reply.name}?`,
      body: "Their email and phone go on the suppression list, the pitch link closes and every queued message is cancelled. Nothing more is ever sent to them.",
      confirm: "Suppress lead",
      tone: "danger",
    });
    if (!ok) return;
    const r = await run(() => post<{ message: string }>(api, { op: "confirm-suppress", replyId: reply.id }), "Could not suppress");
    if (r) {
      toast(r.message);
      refreshed();
    }
  }
  async function dismiss() {
    const r = await run(() => post<{ message: string }>(api, { op: "dismiss-suggestion", replyId: reply.id }), "Could not dismiss");
    if (r) {
      toast(r.message);
      changed();
    }
  }

  return (
    <article className="ib-thread" aria-label={`Conversation with ${reply.name}`}>
      <header className="ib-thread-head">
        <button type="button" className="ib-back" onClick={close} aria-label="Back to the list">
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <div>
          <h2>
            <Link href={`/studio/leads/${reply.lead_id}`}>{reply.name}</Link>
          </h2>
          <p>
            {channelName(reply.channel)} · {reply.stage || "no stage"} · {reply.classification ? labels[reply.classification] : "Reply"}
            {reply.suppressed ? " · suppressed" : ""}
          </p>
        </div>
      </header>
      {flagged && (
        <div className="mg-banner ib-optout" data-tone="warn" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <div>
            <strong>This looks like an opt-out.</strong> Queued messages to this lead were cancelled. Suppress the lead so nothing more is sent, or tell Studio it was a false alarm.
            <div className="mg-bar">
              <button type="button" className="mg-danger" disabled={busy} onClick={() => void suppress()}>
                Suppress lead
              </button>
              <button type="button" disabled={busy} onClick={() => void dismiss()}>
                Not an opt-out
              </button>
            </div>
          </div>
        </div>
      )}
      <ol className="ib-conv" aria-label="Conversation">
        {items.map((m) => (
          <Bubble key={m.id} m={m} current={m.id === reply.id} />
        ))}
      </ol>
      {done ? (
        <p className="ib-done" role="status">
          {reply.outcome === "suppressed" ? "The lead was suppressed." : reply.outcome === "auto" ? "Automatic reply: nothing to answer." : "Answered."}
        </p>
      ) : (
        <form
          className="ib-compose"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label>
            <span>Your answer</span>
            <textarea
              ref={area}
              value={text}
              maxLength={5000}
              rows={4}
              placeholder={reply.channel === "email" ? "Write your answer. Your sender name and address are added for you." : "Write your answer."}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="mg-bar">
            <Select label="After answering" summary={outcomes.find((o) => o.value === outcome)?.label} options={outcomes} value={[outcome]} onChange={([v]) => setOutcome(v)} />
            <span className="mg-grow" />
            <button type="button" disabled={busy} onClick={() => void markAnswered()}>
              Mark as answered
            </button>
            <button type="submit" className="primary" disabled={busy || !text.trim()}>
              Send answer
            </button>
          </div>
          <p className="ib-hint">
            {mock
              ? `${channelName(reply.channel)} is in mock mode: your answer goes to the local test outbox and nobody receives it.`
              : "Sent now through your provider, through the same checks as every message. Threaded as a reply."}
          </p>
          {wa && (
            <div className="mg-banner" data-tone="info" role="status">
              <Info size={16} aria-hidden="true" />
              <div>
                WhatsApp is open with your answer. After you press Send there, confirm it here.
                <div className="mg-bar">
                  <a className="lv-button" href={wa.url} target="_blank" rel="noopener noreferrer">
                    Open WhatsApp again
                  </a>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={async () => {
                      const r = await run(() => post<{ message: string }>(api, { op: "answer-confirm", replyId: reply.id, messageId: wa.messageId, outcome }), "Could not confirm");
                      if (r) {
                        toast(r.message);
                        setWa(null);
                        refreshed();
                      }
                    }}
                  >
                    I sent it
                  </button>
                </div>
              </div>
            </div>
          )}
        </form>
      )}
    </article>
  );
}

function Bubble({ m, current }: { m: ThreadItem; current: boolean }) {
  return (
    <li className="ib-msg" data-dir={m.direction} data-current={current ? "true" : undefined}>
      <div className="ib-msg-meta">
        <strong>{m.direction === "in" ? "Them" : "You"}</strong>
        <time dateTime={m.at}>{when(m.at)}</time>
        {m.delivery && m.direction === "out" && <span className="mg-chip">{m.delivery}</span>}
      </div>
      {m.subject && <p className="ib-subject">{m.subject}</p>}
      {/* inbound text is untrusted: rendered as text only, never as markup */}
      <p className="ib-text">{m.body || "(no text)"}</p>
    </li>
  );
}
