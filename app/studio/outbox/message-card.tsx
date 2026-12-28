"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { post } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import type { MessageRow } from "../../../lib/studio/messaging/messages";
import { useSendMode, useWhatsappMode } from "../mode";

export const api = "/api/studio/messages";
export const statusLabel: Record<string, string> = {
  draft: "Draft",
  approved: "Approved",
  scheduled: "Scheduled",
  sending: "Sending",
  sent: "Sent",
  failed: "Failed",
  cancelled: "Cancelled",
  replied: "Replied",
};
const waModeLabel = { mock: "WhatsApp mock", assisted: "Assisted", cloud: "Cloud API (live)" } as const;
const waModeHelp = {
  mock: "Mock mode: nothing is delivered",
  assisted: "Assisted mode: Studio opens WhatsApp with the text filled in, you press Send",
  cloud: "Cloud API is on: approved template messages are delivered for real",
} as const;
const when = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "";
/** datetime-local value (browser time) → ISO instant */
const toIso = (v: string) => new Date(v).toISOString();
const soon = () => {
  const d = new Date(Date.now() + 3600_000);
  d.setMinutes(0, 0, 0);
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 16);
};

type Props = {
  m: MessageRow;
  /** called after any change so the list reloads */
  changed: () => void;
  selected?: boolean;
  onSelect?: (on: boolean) => void;
  /** hide the lead name link (inside a lead workspace) */
  hideLead?: boolean;
};

/** One message with the actions its status allows. Edit and schedule open inline and close with Escape. */
export function MessageCard({ m, changed, selected, onSelect, hideLead }: Props) {
  const sendMode = useSendMode();
  const waMode = useWhatsappMode();
  const toast = useToast();
  const ask = useAsk();
  const [mode, setMode] = useState<"view" | "edit" | "schedule">("view");
  const [busy, setBusy] = useState(false);
  /** assisted WhatsApp: the wa.me link was prepared and the owner has to press Send there, then confirm */
  const [wa, setWa] = useState<{ url: string; to: string; truncated: boolean; text: string } | null>(null);
  const markRef = useRef<HTMLButtonElement>(null);
  const [subject, setSubject] = useState(m.subject);
  const [body, setBody] = useState(m.body);
  const [at, setAt] = useState(soon);
  const first = useRef<HTMLInputElement>(null);
  const opener = useRef<"edit" | "schedule">("edit");
  const card = useRef<HTMLLIElement>(null);

  async function run(op: string, extra: Record<string, unknown> = {}, ok?: string) {
    setBusy(true);
    try {
      const r = await post<{
        message?: string;
        result?: { ok: boolean; reason?: string; code?: string; status?: string; url?: string; to?: string; truncated?: boolean; text?: string };
      }>(api, {
        op,
        id: m.id,
        ids: [m.id],
        ...extra,
      });
      if (op === "send" && r.result && !r.result.ok)
        toast(r.result.reason ?? "Not sent", {
          tone: "error",
          action:
            r.result.code === "settings_incomplete" || r.result.code === "template_missing"
              ? { label: "Open settings", run: () => void (window.location.href = "/studio/settings") }
              : r.result.code === "opt_in_required"
                ? { label: "Open lead", run: () => void (window.location.href = "/studio/leads/" + m.lead_id) }
                : undefined,
        });
      else if (op === "send" && r.result?.ok && r.result.status === "awaiting_confirmation" && r.result.url) {
        setWa({ url: r.result.url, to: r.result.to ?? "", truncated: !!r.result.truncated, text: r.result.text ?? "" });
        window.open(r.result.url, "_blank", "noopener,noreferrer");
        toast(r.message ?? "WhatsApp opened");
        setTimeout(() => markRef.current?.focus(), 50);
        return;
      } else toast(ok ?? r.message ?? "Done");
      setWa(null);
      setMode("view");
      changed();
      window.dispatchEvent(new Event("studio:changed"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    setMode("view");
    setTimeout(() => card.current?.querySelector<HTMLElement>(`[data-act="${opener.current}"]`)?.focus(), 0);
  };
  // Escape closes the inline editor from anywhere on the page and returns focus to the button that opened it
  useEffect(() => {
    if (mode === "view") return;
    const leave = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setMode("view");
      setTimeout(() => card.current?.querySelector<HTMLElement>(`[data-act="${opener.current}"]`)?.focus(), 0);
    };
    document.addEventListener("keydown", leave);
    return () => document.removeEventListener("keydown", leave);
  }, [mode]);
  // Escape dismisses the "Did you send it?" prompt without recording anything
  useEffect(() => {
    if (!wa) return;
    const leave = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setWa(null);
      setTimeout(() => card.current?.querySelector<HTMLElement>('[data-act="wa"]')?.focus(), 0);
    };
    document.addEventListener("keydown", leave);
    return () => document.removeEventListener("keydown", leave);
  }, [wa]);
  const open = (next: "edit" | "schedule") => {
    opener.current = next;
    setSubject(m.subject);
    setBody(m.body);
    setMode(next);
    setTimeout(() => first.current?.focus(), 0);
  };
  const name = m.lead_name;
  const to = m.channel === "email" ? m.lead_email : m.lead_phone;
  const s = m.status;
  return (
    <li
      ref={card}
      className="mg-card"
      data-status={s}
      data-selected={selected || undefined}
      data-open={mode !== "view" || undefined}
    >
      <div className="mg-head">
        {onSelect && s === "draft" && (
          <input
            type="checkbox"
            aria-label={`Select draft for ${name}`}
            checked={!!selected}
            onChange={(e) => onSelect(e.target.checked)}
          />
        )}
        {hideLead ? (
          <strong>{m.channel === "email" ? "Email" : "WhatsApp"}</strong>
        ) : (
          <Link className="mg-name" href={"/studio/leads/" + m.lead_id}>
            {name}
          </Link>
        )}
        {!hideLead && <span className="mg-chip">{m.channel === "email" ? "Email" : "WhatsApp"}</span>}
        {m.channel === "whatsapp" && ["draft", "approved", "scheduled"].includes(s) && (
          <span className="mg-chip" data-wa-mode={waMode} title={waModeHelp[waMode]}>
            {waModeLabel[waMode]}
          </span>
        )}
        <span className="mg-status" data-status={s}>
          {statusLabel[s] ?? s}
        </span>
        {to && <span className="mg-to">{to}</span>}
        <span className="mg-time">
          {s === "sent" || s === "replied"
            ? "Sent " + when(m.sent_at)
            : s === "scheduled"
              ? "For " + when(m.scheduled_at)
              : "Created " + when(m.created_at)}
        </span>
      </div>
      {mode === "edit" ? (
        <form
          className="mg-edit"
          onSubmit={(e) => {
            e.preventDefault();
            void run("update", { subject, body }, "Draft saved");
          }}
        >
          {m.channel === "email" && (
            <label>
              Subject
              <input ref={first} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
            </label>
          )}
          <label>
            Message
            <textarea
              value={body}
              maxLength={5000}
              onChange={(e) => setBody(e.target.value)}
              ref={(el) => {
                if (el && m.channel !== "email" && !first.current) el.focus();
              }}
            />
          </label>
          <p className="st-sub" style={{ margin: 0 }}>
            Variables like {"{{business}}"} are filled in when you save. Unknown variables are rejected.
          </p>
          <div className="mg-actions">
            <button className="primary" disabled={busy}>
              Save draft
            </button>
            <button type="button" onClick={() => close()}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          {m.subject && <p className="mg-subject">{m.subject}</p>}
          <p className="mg-body">{m.body}</p>
        </>
      )}
      {m.error && (s === "failed" || s === "cancelled") && <p className="mg-error">{m.error}</p>}
      {mode === "schedule" && (
        <form
          className="mg-schedule"
          onSubmit={(e) => {
            e.preventDefault();
            void run("schedule", { at: toIso(at) }, "Scheduled");
          }}
        >
          <label>
            Send on or after
            <input ref={first} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required />
          </label>
          <button className="primary" disabled={busy}>
            Schedule
          </button>
          <button type="button" onClick={() => close()}>
            Cancel
          </button>
        </form>
      )}
      {wa && (
        <div className="mg-wa" role="group" aria-label="Confirm the WhatsApp message was sent">
          <p>
            WhatsApp should have opened a chat with <strong>{wa.to}</strong> with the message filled in. Press <strong>Send</strong> there, then confirm here so
            Studio records it. Nothing is recorded until you do.
          </p>
          {wa.truncated && (
            <p className="mg-error">The message was too long for a link and was shortened. Copy the full text below if you want to paste it yourself.</p>
          )}
          <div className="mg-actions">
            <button ref={markRef} type="button" className="primary" disabled={busy} onClick={() => void run("mark-sent", {}, "Marked as sent")}>
              Mark as sent
            </button>
            <a className="mg-link" href={wa.url} target="_blank" rel="noopener noreferrer">
              Open WhatsApp again
            </a>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(m.body).then(() => toast("Message copied"));
              }}
            >
              Copy message
            </button>
            <button type="button" onClick={() => setWa(null)}>
              Not sent yet
            </button>
          </div>
        </div>
      )}
      {mode === "view" && (
        <div className="mg-actions">
          {s === "draft" && (
            <>
              <button type="button" disabled={busy} data-act="edit" onClick={() => open("edit")}>
                Edit
              </button>
              <button type="button" className="primary" data-shortcut="approve" disabled={busy} onClick={() => void run("approve", {}, "Approved")}>
                Approve
              </button>
              <button type="button" disabled={busy} data-act="schedule" onClick={() => open("schedule")}>
                Approve and schedule…
              </button>
            </>
          )}
          {(s === "approved" || s === "scheduled") && (
            <>
              <button
                type="button"
                className="primary"
                disabled={busy}
                data-act="wa"
                onClick={async () => {
                  if (
                    m.channel === "whatsapp" &&
                    waMode === "cloud" &&
                    !(await ask.confirm({
                      title: "Send this WhatsApp message for real?",
                      confirm: "Send via WhatsApp",
                      tone: "danger",
                      body: <p>It is delivered to {name} through the WhatsApp Business Cloud API using your approved template. This cannot be undone.</p>,
                    }))
                  )
                    return;
                  void run("send");
                }}
              >
                {m.channel === "email"
                  ? `Send now (${sendMode})`
                  : waMode === "assisted"
                    ? "Send on WhatsApp"
                    : waMode === "cloud"
                      ? "Send via WhatsApp (live)"
                      : "Send now (mock)"}
              </button>
              <button type="button" disabled={busy} data-act="schedule" onClick={() => open("schedule")}>
                {s === "scheduled" ? "Reschedule…" : "Schedule…"}
              </button>
              <button type="button" disabled={busy} onClick={() => void run("reopen", {}, "Moved back to draft")}>
                Back to draft
              </button>
            </>
          )}
          {s === "failed" && (
            <button type="button" disabled={busy} onClick={() => void run("retry")}>
              Return to draft
            </button>
          )}
          {["draft", "approved", "scheduled", "failed"].includes(s) && (
            <button
              type="button"
              className="mg-danger"
              disabled={busy}
              onClick={async () => {
                if (
                  await ask.confirm({
                    title: "Cancel this message?",
                    body: `It will not be sent to ${name}.`,
                    confirm: "Cancel message",
                    tone: "danger",
                  })
                )
                  void run("cancel", {}, "Cancelled");
              }}
            >
              Cancel message
            </button>
          )}
          {(s === "cancelled" || s === "draft") && (
            <button type="button" className="mg-danger" disabled={busy} onClick={() => void run("delete", {}, "Deleted")}>
              Delete
            </button>
          )}
          {s === "sent" && m.provider && (
            <span className="mg-to">
              via {m.provider}
              {m.provider === "mock" ? " · not delivered to anyone" : ""}
            </span>
          )}
        </div>
      )}
    </li>
  );
}
