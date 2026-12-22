"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { templatesGet } from "../../../lib/studio/messaging/api";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Empty, FormSelect, PageHead } from "../ui";

type Data = ReturnType<typeof templatesGet>;
type T = Data["templates"][number];
type Preview = { subject: string; body: string; used: string[] };
const api = "/api/studio/templates";
const blank = (): Draft => ({
  id: undefined,
  name: "",
  channel: "email",
  kind: "first",
  subject: "",
  body: "",
  active: true,
});
type Draft = {
  id?: string;
  name: string;
  channel: "email" | "whatsapp";
  kind: "first" | "followup";
  subject: string;
  body: string;
  active: boolean;
};
const toDraft = (t: T): Draft => ({
  id: t.id,
  name: t.name,
  channel: t.channel,
  kind: t.kind,
  subject: t.subject,
  body: t.body,
  active: !!t.active,
});

export function Templates() {
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [preview, setPreview] = useState<Preview>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(
    () =>
      fetch(api, { cache: "no-store" })
        .then((r) => readJson<Data>(r))
        .then((d) => {
          setData(d);
          setError("");
          return d;
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load templates")),
    [],
  );
  useEffect(() => {
    void load().then((d) => d && setDraft((cur) => cur ?? (d.templates[0] ? toDraft(d.templates[0]) : undefined)));
  }, [load]);

  // live preview with sample data; unknown variables show as an inline error
  useEffect(() => {
    if (!draft) return;
    const timer = setTimeout(() => {
      post<Preview>(api, { op: "preview", channel: draft.channel, subject: draft.subject, body: draft.body })
        .then((p) => {
          setPreview(p);
          setProblem("");
        })
        .catch((e) => {
          setPreview(undefined);
          setProblem(e instanceof Error ? e.message : "Cannot preview");
        });
    }, 180);
    return () => clearTimeout(timer);
  }, [draft]);

  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });
  const insert = (v: string) => {
    const el = body.current;
    if (!el || !draft) return;
    const a = el.selectionStart ?? draft.body.length,
      b = el.selectionEnd ?? a;
    const text = `{{${v}}}`;
    set({ body: draft.body.slice(0, a) + text + draft.body.slice(b) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + text.length, a + text.length);
    });
  };
  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const r = await post<Data & { template: T; message: string }>(api, { op: "save", ...draft });
      setData(r);
      setDraft(toDraft(r.template));
      toast(r.message);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!draft?.id) return;
    if (
      !(await ask.confirm({
        title: `Delete “${draft.name}”?`,
        body: "Messages already drafted from it are not changed.",
        confirm: "Delete template",
        tone: "danger",
      }))
    )
      return;
    try {
      const r = await post<Data & { message: string }>(api, { op: "delete", id: draft.id });
      setData(r);
      setDraft(r.templates[0] ? toDraft(r.templates[0]) : undefined);
      toast(r.message);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not delete", { tone: "error" });
    }
  }

  return (
    <div className="st-page">
      <PageHead
        title="Templates"
        sub="Message wording with variables. Drafts fill them in for each lead; unknown variables are rejected."
      >
        <button type="button" className="lv-button" onClick={() => { setDraft(blank()); setPreview(undefined); }}>
          <Plus size={15} aria-hidden="true" /> New template
        </button>
      </PageHead>
      {error ? (
        <div className="st-error" role="alert">
          <strong>Could not load templates</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="mg-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      ) : (
        <div className="mg-split">
          <ul className="mg-tlist" aria-label="Templates">
            {data.templates.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-current={draft?.id === t.id}
                  onClick={() => setDraft(toDraft(t))}
                >
                  {t.name}
                  <small>
                    {t.channel === "email" ? "Email" : "WhatsApp"} · {t.kind === "first" ? "first message" : "follow-up"}
                    {t.active ? "" : " · off"}
                  </small>
                </button>
              </li>
            ))}
          </ul>
          {draft ? (
            <form
              key={draft.id ?? "new"}
              className="mg-form"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
              aria-label="Template editor"
            >
              <label>
                Name
                <input value={draft.name} maxLength={80} required onChange={(e) => set({ name: e.target.value })} />
              </label>
              <div className="mg-row">
                <FormSelect
                  name="channel"
                  label="Channel"
                  items={[
                    { value: "email", label: "Email" },
                    { value: "whatsapp", label: "WhatsApp" },
                  ]}
                  value={draft.channel}
                  onChange={(v) => set({ channel: v as Draft["channel"] })}
                />
                <FormSelect
                  name="kind"
                  label="Used for"
                  items={[
                    { value: "first", label: "First message" },
                    { value: "followup", label: "Follow-up" },
                  ]}
                  value={draft.kind}
                  onChange={(v) => set({ kind: v as Draft["kind"] })}
                />
              </div>
              {draft.channel === "email" && (
                <label>
                  Subject
                  <input value={draft.subject} maxLength={200} onChange={(e) => set({ subject: e.target.value })} />
                </label>
              )}
              <label>
                Message
                <textarea ref={body} value={draft.body} maxLength={5000} required onChange={(e) => set({ body: e.target.value })} />
              </label>
              <div className="mg-vars" role="group" aria-label="Insert a variable">
                {data.variables.map((v) => (
                  <button key={v} type="button" onClick={() => insert(v)}>
                    {`{{${v}}}`}
                  </button>
                ))}
              </div>
              {problem && (
                <p className="mg-invalid" role="alert">
                  {problem}
                </p>
              )}
              <div className="mg-preview" aria-live="polite">
                <h3>Preview with sample data</h3>
                {preview ? (
                  <>
                    {draft.channel === "email" && <p><strong>{preview.subject}</strong></p>}
                    <p>{preview.body}</p>
                  </>
                ) : (
                  <p>{problem ? "Fix the variable above to see the preview." : "Writing…"}</p>
                )}
              </div>
              <label className="mg-check">
                <input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />
                Available when drafting messages
              </label>
              <div className="mg-actions">
                <button className="primary" disabled={busy || !!problem}>
                  {draft.id ? "Save template" : "Create template"}
                </button>
                {draft.id && !draft.id.startsWith("default-") && (
                  <button type="button" className="mg-danger" onClick={() => void remove()}>
                    Delete
                  </button>
                )}
              </div>
            </form>
          ) : (
            <Empty title="No templates yet">Create one to reuse your wording for every lead.</Empty>
          )}
        </div>
      )}
    </div>
  );
}
