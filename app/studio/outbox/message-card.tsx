"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { post } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import type { MessageRow } from "../../../lib/studio/messaging/messages";
import { useSendMode } from "../mode";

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
  const toast = useToast();
  const ask = useAsk();
  const [mode, setMode] = useState<"view" | "edit" | "schedule">("view");
  const [busy, setBusy] = useState(false);
  const [subject, setSubject] = useState(m.subject);
  const [body, setBody] = useState(m.body);
  const [at, setAt] = useState(soon);
  const first = useRef<HTMLInputElement>(null);
  const opener = useRef<"edit" | "schedule">("edit");
  const card = useRef<HTMLLIElement>(null);

  async function run(op: string, extra: Record<string, unknown> = {}, ok?: string) {
    setBusy(true);
    try {
      const r = await post<{ message?: string; result?: { ok: boolean; reason?: string; code?: string } }>(api, {
        op,
        id: m.id,
        ids: [m.id],
        ...extra,
      });
      if (op === "send" && r.result && !r.result.ok)
        toast(r.result.reason ?? "Not sent", {
          tone: "error",
          action:
            r.result.code === "settings_incomplete"
              ? { label: "Open settings", run: () => void (window.location.href = "/studio/settings") }
              : undefined,
        });
      else toast(ok ?? r.message ?? "Done");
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
      {mode === "view" && (
        <div className="mg-actions">
          {s === "draft" && (
            <>
              <button type="button" disabled={busy} data-act="edit" onClick={() => open("edit")}>
                Edit
              </button>
              <button type="button" className="primary" disabled={busy} onClick={() => void run("approve", {}, "Approved")}>
                Approve
              </button>
              <button type="button" disabled={busy} data-act="schedule" onClick={() => open("schedule")}>
                Approve and schedule…
              </button>
            </>
          )}
          {(s === "approved" || s === "scheduled") && (
            <>
              <button type="button" className="primary" disabled={busy} onClick={() => void run("send")}>
                Send now ({m.channel === "email" ? sendMode : "mock"})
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
