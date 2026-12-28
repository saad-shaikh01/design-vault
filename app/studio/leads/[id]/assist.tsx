"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { Sparkles, X } from "lucide-react";
import type { Output, Plan } from "../../../../lib/studio/assist/engine";
import type { assistGet } from "../../../../lib/studio/assist/api";
import { LABELS } from "../../../../lib/studio/inbox/classify";
import { post, readJson } from "../../client";
import { useToast } from "../../toast";
import { useAsk } from "../../dialog";
import { Select } from "../../select";
import { Empty } from "../../ui";
import type { Ctx } from "./tabs";
import "../../assist.css";

type State = ReturnType<typeof assistGet>;
type Req = { kind: string; messageId?: string };
const api = "/api/studio/assist";
const TONES = [
  { value: "friendly", label: "Friendly" },
  { value: "formal", label: "Formal" },
  { value: "short", label: "Short" },
];
const LANGS = [
  { value: "en", label: "English" },
  { value: "ur", label: "Urdu" },
  { value: "mixed", label: "Urdu + English" },
];
const money = (n: number | null) => (n === null ? "unknown" : n === 0 ? "free" : "about $" + (n < 0.01 ? n.toFixed(5) : n.toFixed(3)));

function GenerateButton({ label, busy, disabled, onClick }: { label: string; busy: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}>
      <Sparkles size={14} aria-hidden="true" /> {busy ? "Working…" : label}
    </button>
  );
}
function Notices({ o }: { o?: Output }) {
  return o?.notices.length ? (
    <p className="as-note" role="status">
      {o.notices.join(" ")}
    </p>
  ) : null;
}
function Items({ items, label, subject, copy, draft }: { items: string[]; label: string; subject?: string; copy: (t: string) => void; draft: (s: string, t: string) => void }) {
  return (
    <ul className="as-list" aria-label={label}>
      {items.map((t) => (
        <li key={t}>
          <span>{t}</span>
          <span className="as-row">
            <button type="button" onClick={() => copy(t)}>Copy</button>
            {subject !== undefined && <button type="button" onClick={() => draft(subject || "Re: your reply", t)}>Save as draft</button>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** AI assistance for one lead. Everything is a suggestion: nothing is sent and no stage changes without a click. */
export function AssistTab({ l, run, reload }: Ctx) {
  const toast = useToast();
  const ask = useAsk();
  const [state, setState] = useState<State>();
  const [tone, setTone] = useState("friendly");
  const [lang, setLang] = useState("en");
  const [engine, setEngine] = useState("local");
  const [pending, setPending] = useState<{ req: Req; plan: Plan }>();
  const [results, setResults] = useState<Record<string, Output>>({});
  const [busy, setBusy] = useState("");

  const load = useCallback(
    () =>
      fetch(`${api}?leadId=${l.id}`, { cache: "no-store" })
        .then((r) => readJson<State>(r))
        .then((s) => {
          setState(s);
          return s;
        })
        .catch((e) => toast(e instanceof Error ? e.message : "Could not load", { tone: "error" })),
    [l.id, toast],
  );
  useEffect(() => {
    void load().then((s) => {
      if (!s) return;
      setTone(s.settings.tone);
      setLang(s.settings.language);
      setEngine(s.settings.cloudEnabled ? s.settings.provider : "local");
    });
  }, [load]);
  const body = (req: Req) => ({ ...req, leadId: l.id, tone, language: lang, provider: engine });
  async function start(req: Req) {
    setBusy(req.kind);
    try {
      const { plan } = await post<{ plan: Plan }>(api, { op: "plan", request: body(req) });
      if (plan.problem) throw Error(plan.problem);
      if (plan.external) setPending({ req, plan });
      else await go(req);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not prepare", { tone: "error" });
    } finally {
      setBusy("");
    }
  }
  async function go(req: Req, confirm?: { hash: string; cost: boolean }) {
    setBusy(req.kind);
    try {
      const { output } = await post<{ output: Output }>(api, { op: "run", request: body(req), confirm });
      setResults((r) => ({ ...r, [req.kind + (req.messageId ?? "")]: output }));
      setPending(undefined);
      void load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Assist failed", { tone: "error" });
    } finally {
      setBusy("");
    }
  }
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    toast("Copied");
  };
  async function draft(subject: string, text: string) {
    try {
      await post("/api/studio/messages", { op: "create", leadId: l.id, channel: "email", kind: "manual", subject, body: text });
      toast("Saved as a draft. Review and approve it in the Outbox.");
      window.dispatchEvent(new Event("studio:changed"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save the draft", { tone: "error" });
    }
  }
  async function suppress(replyId: string) {
    if (!(await ask.confirm({ title: "Stop contacting this lead?", body: "Their email, phone and domain are added to the suppression list and queued messages are cancelled.", confirm: "Suppress contact", tone: "danger" }))) return;
    try {
      const r = await post<{ message: string }>("/api/studio/inbox", { op: "confirm-suppress", replyId });
      toast(r.message);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not suppress", { tone: "error" });
    }
  }

  if (!state) return <p aria-busy="true">Loading assistant…</p>;
  const enabled = state.providers.filter((p) => p.id === "local" || (state.settings.cloudEnabled && p.enabled));
  const engineOptions = enabled.map((p) => ({ value: p.id, label: p.id === "local" ? "Local (no network)" : `${p.id} · ${p.model}` }));
  const out = (k: string) => results[k];
  const gen = (req: Req, label: string) => (
    <GenerateButton key={label} label={label} busy={busy === req.kind} disabled={!!busy} onClick={() => void start(req)} />
  );
  return (
    <div className="as">
      <section aria-labelledby="as-engine">
        <h2 id="as-engine">AI assistance</h2>
        <p>
          Suggestions only. Nothing is sent and no stage changes until you click. The local engine writes from templates on this computer. Cloud models are
          off unless you turn them on in Settings, and you always see what would be sent first.
        </p>
        <div className="as-controls">
          <label className="as-field"><span>Engine</span><Select label="Engine" valueInName options={engineOptions} value={[engine]} onChange={([v]) => setEngine(v)} /></label>
          <label className="as-field"><span>Tone</span><Select label="Tone" valueInName options={TONES} value={[tone]} onChange={([v]) => setTone(v)} /></label>
          <label className="as-field"><span>Language</span><Select label="Language" valueInName options={LANGS} value={[lang]} onChange={([v]) => setLang(v)} /></label>
        </div>
        {l.blocked && <p className="as-note">This lead is marked Do not contact. Cloud models never receive its data.</p>}
      </section>

      <section aria-labelledby="as-open">
        <h3 id="as-open">Opening line and subject</h3>
        <div className="as-row">{gen({ kind: "first_line" }, "Suggest opening lines")}{gen({ kind: "subjects" }, "Suggest subject lines")}</div>
        {out("first_line")?.lines && <Items copy={copy} draft={draft} items={out("first_line")!.lines!} label="Opening line suggestions" />}
        <Notices o={out("first_line")} />
        {out("subjects")?.subjects && <Items copy={copy} draft={draft} items={out("subjects")!.subjects!} label="Subject line suggestions" />}
        <Notices o={out("subjects")} />
      </section>

      <section aria-labelledby="as-reply">
        <h3 id="as-reply">Replies</h3>
        {state.replies.length ? (
          <ul className="as-replies">
            {state.replies.map((m) => {
              const c = out("classify_reply" + m.id);
              const d = out("reply_drafts" + m.id);
              return (
                <li key={m.id}>
                  <blockquote>{m.text}</blockquote>
                  <div className="as-row">
                    {gen({ kind: "classify_reply", messageId: m.id }, "Classify")}
                    {gen({ kind: "reply_drafts", messageId: m.id }, "Suggest reply")}
                  </div>
                  {c?.classifications && (
                    <ol className="as-labels" aria-label="Suggested classification">
                      {c.classifications.map((x, i) => (
                        <li key={x.label + x.source} data-optout={x.label === "opt_out"}>
                          <strong>{LABELS[x.label]}</strong> <small>{x.source === "rules" ? "built-in rules" : "model suggestion"}</small>
                          {x.reason && <span> · {x.reason}</span>}
                          {i === 0 && x.label === "opt_out" && (
                            <button type="button" onClick={() => void suppress(m.id)}>Suppress contact</button>
                          )}
                        </li>
                      ))}
                      {c.suggestedStage && (
                        <li>
                          Suggested stage: <strong>{c.suggestedStage}</strong>{" "}
                          <button type="button" onClick={() => void run("stage", { stage: c.suggestedStage, follow: l.follow })}>Move lead</button>
                        </li>
                      )}
                    </ol>
                  )}
                  <Notices o={c} />
                  {d?.drafts && <Items copy={copy} draft={draft} items={d.drafts} label="Suggested replies" subject="" />}
                  <Notices o={d} />
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty title="No replies logged for this lead">Replies logged in the Inbox appear here for classification.</Empty>
        )}
        <h4>Objection snippets</h4>
        <ul className="as-list" aria-label="Objection snippets">
          {state.objections.map((o) => (
            <li key={o.id}>
              <div>
                <strong>{o.title}</strong>
                <p>{o.text[lang as "en"]}</p>
              </div>
              <span className="as-row"><button type="button" onClick={() => copy(o.text[lang as "en"])}>Copy</button></span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="as-audit">
        <h3 id="as-audit">Audit summary</h3>
        {l.audit ? gen({ kind: "audit_summary" }, "Summarise the audit") : <p>Run a website review first (Audit tab).</p>}
        {out("audit_summary")?.summary && (
          <div className="as-summary">
            <h4>For you</h4><p>{out("audit_summary")!.summary!.owner}</p>
            <h4>Client-safe</h4><p>{out("audit_summary")!.summary!.client}</p>
            <div className="as-row"><button type="button" onClick={() => copy(out("audit_summary")!.summary!.client)}>Copy client-safe version</button></div>
          </div>
        )}
        <Notices o={out("audit_summary")} />
      </section>

      <section aria-labelledby="as-time">
        <h3 id="as-time">Best time to send</h3>
        <p><strong>{state.bestTime.day}, {state.bestTime.window}</strong> <small>({state.bestTime.basis})</small></p>
        <p>{state.bestTime.note}</p>
        <Link href={"/studio/outbox?status=draft&lead=" + l.id}>Open drafts in Outbox</Link>
      </section>

      <Dialog.Root open={!!pending} onOpenChange={(o) => !o && setPending(undefined)}>
        <Dialog.Portal>
          <Dialog.Overlay className="st-overlay" />
          <Dialog.Content className="st-dialog studio-dialog as-dialog">
            {pending && (
              <div>
                <Dialog.Title>Send to {pending.plan.provider}?</Dialog.Title>
                <Dialog.Description asChild>
                  <div className="st-dialog-body">
                    <p>This is exactly what will leave this computer. Email, phone, notes and the contact name are never included.</p>
                  </div>
                </Dialog.Description>
                <pre className="as-data" tabIndex={0} aria-label="Data that will be sent">{JSON.stringify(pending.plan.data, null, 2)}</pre>
                <p>
                  Estimated cost: <strong>{money(pending.plan.estimate.cost)}</strong> · about {pending.plan.estimate.inputTokens} tokens in, {pending.plan.estimate.outputTokens} out.{" "}
                  {pending.plan.estimate.note}
                </p>
                <p>
                  This month: {pending.plan.month.used} of {pending.plan.month.limit} assist requests
                  {pending.plan.month.service?.cap != null && ` · ${pending.plan.month.service.attempts} of ${pending.plan.month.service.cap} ${pending.plan.provider} calls`}.
                </p>
                <div className="st-dialog-actions">
                  <button type="button" onClick={() => setPending(undefined)}>Cancel</button>
                  <button type="button" className="primary" disabled={!!busy} onClick={() => void go(pending.req, { hash: pending.plan.hash, cost: true })}>
                    {busy ? "Sending…" : "Send and accept the cost"}
                  </button>
                </div>
              </div>
            )}
            <Dialog.Close className="st-dialog-x" aria-label="Close dialog">
              <X size={16} aria-hidden="true" />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
