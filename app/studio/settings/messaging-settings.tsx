"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { messagingGet } from "../../../lib/studio/messaging/api";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { FormSelect, fields } from "../ui";

type Data = ReturnType<typeof messagingGet>;
const api = "/api/studio/messaging";
const hours = Array.from({ length: 25 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, "0")}:00` }));
const zones = [
  "UTC",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Australia/Sydney",
];
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Sender identity, caps, send window, suppression list and the mock outbox. */
export function MessagingSettings() {
  const toast = useToast();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      fetch(api, { cache: "no-store" })
        .then((r) => readJson<Data>(r))
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  async function run(body: Record<string, unknown>, after?: () => void) {
    setBusy(true);
    try {
      const r = await post<Data & { message: string }>(api, body);
      setData(r);
      toast(r.message);
      after?.();
      window.dispatchEvent(new Event("studio:changed"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  if (error)
    return (
      <div className="st-error" role="alert">
        <strong>Could not load messaging settings</strong>
        <span>{error}</span>
        <button type="button" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="mg-skeleton" aria-hidden="true">
        <span />
        <span />
      </div>
    );
  const s = data.settings;
  const missing = [...new Set([...data.ready.email, ...data.ready.whatsapp])];
  return (
    <>
      <section className="mg-section" aria-labelledby="ms-id">
        <h2 id="ms-id">Sender and sending rules</h2>
        <p>
          Provider mode: <strong>mock</strong>. Sends are written to a local test outbox and nothing is delivered. Email needs a sender name and a postal
          address (they go in every email footer with an unsubscribe link). You are responsible for CAN-SPAM, GDPR/PECR and local telemarketing rules; this
          is not legal advice.
        </p>
        {missing.length > 0 && (
          <div className="mg-banner" data-tone="warn" role="status">
            Sending is blocked until you add: {missing.join(", ")}.
          </div>
        )}
        <form
          className="mg-form"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            const v = fields(e);
            void run({
              op: "settings",
              sender: v.sender,
              postalAddress: v.postalAddress,
              emailCap: v.emailCap,
              whatsappCap: v.whatsappCap,
              windowStart: v.windowStart,
              windowEnd: v.windowEnd,
              timezone: v.timezone,
            });
          }}
        >
          <label>
            Sender name
            <input name="sender" defaultValue={s.sender} maxLength={120} placeholder="Your name or business" />
          </label>
          <label>
            Postal address
            <textarea name="postalAddress" defaultValue={s.postalAddress} maxLength={300} placeholder="Street, city, postcode, country" style={{ minHeight: "5em" }} />
          </label>
          <div className="mg-row">
            <label>
              Daily email cap (max 100)
              <input name="emailCap" type="number" min={1} max={100} defaultValue={s.emailCap} required />
            </label>
            <label>
              Daily WhatsApp cap (max 100)
              <input name="whatsappCap" type="number" min={1} max={100} defaultValue={s.whatsappCap} required />
            </label>
          </div>
          <div className="mg-row">
            <FormSelect name="windowStart" label="Send window opens" items={hours.slice(0, 24)} value={String(s.windowStart)} />
            <FormSelect name="windowEnd" label="Send window closes" items={hours.slice(1)} value={String(s.windowEnd)} />
          </div>
          <FormSelect
            name="timezone"
            label="Time zone for caps and the send window"
            items={[...new Set([s.timezone, ...zones])]}
            value={s.timezone}
          />
          <p className="st-sub" style={{ margin: 0 }}>
            Sent today: email {data.caps.email.used}/{data.caps.email.cap}, WhatsApp {data.caps.whatsapp.used}/{data.caps.whatsapp.cap}.
          </p>
          <div className="mg-actions">
            <button className="primary" disabled={busy}>
              Save settings
            </button>
          </div>
        </form>
      </section>

      <section className="mg-section" aria-labelledby="ms-sup">
        <h2 id="ms-sup">Suppression list</h2>
        <p>Addresses, numbers and domains that are never contacted. Checked again at the moment of sending. Unsubscribes and “do not contact” add entries here.</p>
        <form
          className="mg-add"
          onSubmit={(e) => {
            const form = e.currentTarget;
            const v = fields(e);
            void run({ op: "suppress", kind: v.kind, value: v.value, reason: v.reason }, () => form.reset());
          }}
        >
          <FormSelect
            name="kind"
            label="Type"
            items={[
              { value: "email", label: "Email" },
              { value: "phone", label: "Phone" },
              { value: "domain", label: "Domain" },
            ]}
            value="email"
          />
          <label>
            Value
            <input name="value" required maxLength={200} placeholder="name@example.com" />
          </label>
          <label>
            Reason (optional)
            <input name="reason" maxLength={200} />
          </label>
          <button disabled={busy}>Add</button>
        </form>
        {data.suppression.length ? (
          <table className="mg-table">
            <thead>
              <tr>
                <th>Entry</th>
                <th>Type</th>
                <th>Reason</th>
                <th>Added</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.suppression.map((r) => (
                <tr key={r.key}>
                  <td>{r.key}</td>
                  <td>{r.kind}</td>
                  <td>{r.reason || "—"}</td>
                  <td>{when(r.created_at)}</td>
                  <td>
                    <button type="button" aria-label={`Remove ${r.key} from the suppression list`} disabled={busy} onClick={() => void run({ op: "unsuppress", key: r.key })}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="dq-empty">Nobody is suppressed yet.</p>
        )}
      </section>

      <section className="mg-section" aria-labelledby="ms-out">
        <h2 id="ms-out">Mock outbox</h2>
        <p>The last messages the mock provider accepted in this server session. Use it to check the exact text, footer and headers before a real provider is connected.</p>
        {data.outbox.length ? (
          <ul className="mg-list">
            {data.outbox.map((o) => (
              <li className="mg-card" key={o.providerId + o.messageId}>
                <div className="mg-head">
                  <strong>{o.to}</strong>
                  <span className="mg-chip">{o.channel}</span>
                  <span className="mg-time">{when(o.at)}</span>
                </div>
                {o.subject && <p className="mg-subject">{o.subject}</p>}
                <p className="mg-body mg-mono">{o.text}</p>
                {Object.keys(o.headers).length > 0 && (
                  <p className="mg-to">{Object.entries(o.headers).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="dq-empty">Nothing has been sent through the mock provider since the server started.</p>
        )}
      </section>

      <section className="mg-section" aria-labelledby="ms-log">
        <h2 id="ms-log">Send log</h2>
        <p>Every send and every policy decision, newest first. The log is append-only.</p>
        {data.log.length ? (
          <table className="mg-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>Channel</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {data.log.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.ts)}</td>
                  <td>{r.action}</td>
                  <td>{r.channel ?? "—"}</td>
                  <td>{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="dq-empty">No activity yet.</p>
        )}
      </section>
    </>
  );
}
