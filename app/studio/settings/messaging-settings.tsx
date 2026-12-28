"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { messagingGet } from "../../../lib/studio/messaging/api";
import { post, readJson } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { Info, TriangleAlert } from "lucide-react";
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
  const ask = useAsk();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** WhatsApp mode chosen in the dropdown but not saved yet (decides which fields are shown) */
  const [waPick, setWaPick] = useState<string | null>(null);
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
  const email = data.email;
  const wa = data.whatsapp;
  const tpl = s.whatsappTemplates;
  const list = (v: FormDataEntryValue | undefined) =>
    String(v ?? "")
      .split(/[\s,]+/)
      .filter(Boolean);
  const missing = [...new Set([...data.ready.email, ...data.ready.whatsapp])];
  return (
    <>
      <section className="mg-section" aria-labelledby="ms-id">
        <h2 id="ms-id">Sender and sending rules</h2>
        <p>
          Email needs a sender name and a postal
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

      <section className="mg-section" aria-labelledby="ms-email">
        <h2 id="ms-email">Email delivery</h2>
        <div className="mg-banner" data-tone={email.live ? "warn" : "info"} role="status" data-mode={email.live ? "live" : "mock"}>
          {email.live ? <TriangleAlert size={16} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}
          <span>
            {email.live ? (
              <>
                <strong>Live mode.</strong> Approved emails are delivered to real people through {email.provider === "resend" ? "Resend" : "SMTP"}.
                {email.warmupLimit !== null && <> Warm-up day {email.warmupDay}: at most {email.warmupLimit} emails today.</>}
              </>
            ) : (
              <>
                <strong>Mock mode.</strong> Nothing is delivered. Emails go to the local test outbox below. Real sending is off until you choose a provider
                and switch it on.
              </>
            )}
          </span>
        </div>
        {email.warnings.map((w) => (
          <div className="mg-banner" data-tone="warn" role="status" key={w}>
            <TriangleAlert size={16} aria-hidden="true" />
            <span>{w}</span>
          </div>
        ))}
        <form
          className="mg-form"
          aria-label="Email provider settings"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            const v = fields(e);
            void run({
              op: "settings",
              emailProvider: v.emailProvider,
              fromEmail: v.fromEmail,
              replyTo: v.replyTo,
              domainCap: v.domainCap,
              spacingMin: v.spacingMin,
              spacingMax: v.spacingMax,
              warmup: v.warmup === "on",
            });
          }}
        >
          <FormSelect
            name="emailProvider"
            label="Provider"
            items={[
              { value: "mock", label: "Mock (nothing is delivered)" },
              { value: "smtp", label: "SMTP server" },
              { value: "resend", label: "Resend" },
            ]}
            value={s.emailProvider}
          />
          <p className="st-sub" style={{ margin: 0 }}>
            {s.emailProvider === "mock"
              ? "Credentials are never entered here. For a real provider set them in the server environment (SMTP: STUDIO_SMTP_HOST, STUDIO_SMTP_PORT, STUDIO_SMTP_USER, STUDIO_SMTP_PASS; Resend: RESEND_API_KEY) and restart."
              : email.configured
                ? "Server credentials found. They are read from the environment and never shown here."
                : `Server credentials missing: ${email.missingEnv.join(", ")}. Add them to the server environment and restart.`}
          </p>
          <div className="mg-row">
            <label>
              From address
              <input name="fromEmail" type="email" defaultValue={s.fromEmail} maxLength={254} placeholder="you@yourdomain.com" />
            </label>
            <label>
              Reply-to address (optional)
              <input name="replyTo" type="email" defaultValue={s.replyTo} maxLength={254} />
            </label>
          </div>
          <div className="mg-row">
            <label>
              Emails per recipient domain per day
              <input name="domainCap" type="number" min={1} max={50} defaultValue={s.domainCap} required />
            </label>
            <label className="mg-check">
              <input name="warmup" type="checkbox" defaultChecked={s.warmup} />
              <span>Warm-up ramp: start at 5 emails a day and grow over 9 days</span>
            </label>
          </div>
          <div className="mg-row">
            <label>
              Shortest gap between emails (seconds)
              <input name="spacingMin" type="number" min={0} max={600} defaultValue={s.spacingMin} required />
            </label>
            <label>
              Longest gap (seconds)
              <input name="spacingMax" type="number" min={0} max={900} defaultValue={s.spacingMax} required />
            </label>
          </div>
          <div className="mg-actions">
            <button className="primary" disabled={busy}>
              Save email settings
            </button>
            {email.live ? (
              <button type="button" disabled={busy} onClick={() => void run({ op: "settings", realSending: false })}>
                Turn real sending off
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || s.emailProvider === "mock" || !s.fromEmail}
                title={s.emailProvider === "mock" || !s.fromEmail ? "Save a provider and a from address first" : undefined}
                onClick={async () => {
                  const ok = await ask.confirm({
                    title: "Turn real email sending on?",
                    confirm: "Turn real sending on",
                    tone: "danger",
                    body: (
                      <p>
                        Approved emails will be delivered to real people through {s.emailProvider === "resend" ? "Resend" : "SMTP"} from {s.fromEmail}. Daily
                        limits, the warm-up ramp, the per-domain limit, spacing and the suppression list stay in force. You are responsible for compliance.
                      </p>
                    ),
                  });
                  if (ok) void run({ op: "settings", realSending: true, confirmRealSending: true });
                }}
              >
                Turn real sending on…
              </button>
            )}
          </div>
        </form>
        <form
          className="mg-add"
          aria-label="Send a test email to yourself"
          onSubmit={(e) => {
            const v = fields(e);
            void run({ op: "test-email", to: v.to });
          }}
        >
          <label>
            Send a test email to myself
            <input name="to" type="email" required defaultValue={s.fromEmail || s.replyTo} maxLength={254} placeholder="your own address" />
          </label>
          <button disabled={busy || missing.length > 0}>Send test email</button>
          <span className="st-sub">{email.live ? "Delivered for real to your own address." : "Mock mode: written to the test outbox only."} Only your from or reply-to address is accepted.</span>
        </form>
        {email.bounces.sent > 0 && (
          <p className="st-sub">
            Last 7 days: {email.bounces.sent} real emails sent, {email.bounces.hard} hard bounces ({(email.bounces.rate * 100).toFixed(1)}%).
          </p>
        )}
      </section>

      <section className="mg-section" aria-labelledby="ms-wa">
        <h2 id="ms-wa">WhatsApp</h2>
        <div className="mg-banner" data-tone={wa.live ? "warn" : "info"} role="status" data-mode={wa.mode}>
          {wa.live ? <TriangleAlert size={16} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}
          <span>
            {wa.mode === "cloud" ? (
              <>
                <strong>Cloud API is on.</strong> Approved template messages are delivered for real to people who opted in, through the WhatsApp Business
                Platform.
              </>
            ) : wa.mode === "assisted" ? (
              <>
                <strong>Assisted mode.</strong> Studio opens WhatsApp with the message filled in. You press Send there, then mark it as sent. Nothing is sent
                automatically and your number is never automated.
              </>
            ) : (
              <>
                <strong>Mock mode.</strong> Nothing is delivered. WhatsApp messages go to the local test outbox. Choose assisted mode to send by hand from your
                own WhatsApp.
              </>
            )}
          </span>
        </div>
        {wa.warnings.map((w) => (
          <div className="mg-banner" data-tone="warn" role="status" key={w}>
            <TriangleAlert size={16} aria-hidden="true" />
            <span>{w}</span>
          </div>
        ))}
        <form
          className="mg-form"
          aria-label="WhatsApp settings"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            const v = fields(e);
            void run({
              op: "settings",
              whatsappMode: v.whatsappMode,
              // leaving cloud mode always switches the live API off
              ...(v.whatsappMode !== "cloud" && { whatsappLive: false }),
              defaultCountry: v.defaultCountry,
              // template fields only exist while Cloud API is the selected mode; otherwise keep what is saved
              ...(v.firstName !== undefined && {
              whatsappTemplates: {
                first: { name: String(v.firstName ?? "").trim(), language: String(v.firstLang ?? "en").trim() || "en", params: list(v.firstParams) },
                followup: { name: String(v.followName ?? "").trim(), language: String(v.followLang ?? "en").trim() || "en", params: list(v.followParams) },
              },
              }),
            }, () => setWaPick(null));
          }}
        >
          <FormSelect
            name="whatsappMode"
            label="Mode"
            items={[
              { value: "mock", label: "Mock (nothing is delivered)" },
              { value: "assisted", label: "Assisted (you press Send in WhatsApp)" },
              { value: "cloud", label: "Cloud API (optional, approved templates)" },
            ]}
            value={s.whatsappMode}
            onChange={setWaPick}
          />
          <FormSelect
            name="defaultCountry"
            label="Default country for numbers without a country code"
            items={[{ value: "", label: "None (require +country code)" }, ...wa.countries.map((x) => ({ value: x.iso, label: `${x.name} (+${x.dial})` }))]}
            value={s.defaultCountry}
          />
          <p className="st-sub" style={{ margin: 0 }}>
            Numbers are converted to international format (E.164) before any link or message is built. A number that cannot be converted is rejected, never guessed.
          </p>
          {(waPick ?? s.whatsappMode) === "cloud" && (
            <>
              <p className="st-sub" style={{ margin: 0 }}>
                {wa.configured
                  ? "Server credentials found. They are read from the environment and never shown here."
                  : `Server credentials missing: ${wa.missingEnv.join(", ") || "WHATSAPP_MODE=cloud, WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID"}. Add them to the server environment and restart.`}{" "}
                Meta only allows business-started messages as approved templates, and only to people who opted in. Enter the template names exactly as approved in Meta
                Business Manager. Parameters fill {"{{1}}"}, {"{{2}}"}… in order; use variable names such as contact, business, city, pitch_link.
              </p>
              <fieldset className="mg-tpl">
                <legend className="sr-only">First message template</legend>
                <h3>First message template</h3>
                <div className="mg-row">
                  <label>
                    Template name
                    <input name="firstName" defaultValue={tpl.first.name} maxLength={512} placeholder="website_concept_intro" />
                  </label>
                  <label>
                    Language
                    <input name="firstLang" defaultValue={tpl.first.language} maxLength={8} placeholder="en_GB" />
                  </label>
                </div>
                <label>
                  Parameters in order
                  <input name="firstParams" defaultValue={tpl.first.params.join(", ")} placeholder="contact, business, pitch_link" />
                </label>
              </fieldset>
              <fieldset className="mg-tpl">
                <legend className="sr-only">Follow-up template</legend>
                <h3>Follow-up template</h3>
                <div className="mg-row">
                  <label>
                    Template name
                    <input name="followName" defaultValue={tpl.followup.name} maxLength={512} placeholder="website_concept_followup" />
                  </label>
                  <label>
                    Language
                    <input name="followLang" defaultValue={tpl.followup.language} maxLength={8} placeholder="en_GB" />
                  </label>
                </div>
                <label>
                  Parameters in order
                  <input name="followParams" defaultValue={tpl.followup.params.join(", ")} placeholder="contact, business" />
                </label>
              </fieldset>
            </>
          )}
          <div className="mg-actions">
            <button className="primary" disabled={busy}>
              Save WhatsApp settings
            </button>
            {s.whatsappMode === "cloud" &&
              (s.whatsappLive ? (
                <button type="button" disabled={busy} onClick={() => void run({ op: "settings", whatsappLive: false })}>
                  Turn Cloud API off
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || !tpl.first.name}
                  title={!tpl.first.name ? "Save an approved first-message template first" : undefined}
                  onClick={async () => {
                    const ok = await ask.confirm({
                      title: "Turn the WhatsApp Cloud API on?",
                      confirm: "Turn Cloud API on",
                      tone: "danger",
                      body: (
                        <p>
                          Approved WhatsApp messages will be delivered to real people through your WhatsApp Business number, as approved templates, and only to leads
                          marked as opted in. Caps, the send window and the suppression list stay in force. You are responsible for consent and compliance.
                        </p>
                      ),
                    });
                    if (ok) void run({ op: "settings", whatsappLive: true, confirmRealWhatsapp: true });
                  }}
                >
                  Turn Cloud API on…
                </button>
              ))}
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
