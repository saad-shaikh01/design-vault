"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Phone, Trash2 } from "lucide-react";
import type { Contact } from "../../../../lib/studio/crm/contacts";
import type { FieldDef } from "../../../../lib/studio/crm/fields";
import type { Interaction } from "../../../../lib/studio/crm/interactions";
import { post, readJson } from "../../client";
import { useAsk } from "../../dialog";
import { useToast } from "../../toast";
import { Empty, Field, FormSelect, fields } from "../../ui";
import "../../crm/crm.css";
import type { Ctx } from "./tabs";

type CrmContact = Contact & { tel: string | null; localTime: string };
type Assist = { available: boolean; reason: string; text: string; url: string | null; profileUrl: string | null };
type Data = {
  contacts: CrmContact[];
  interactions: Interaction[];
  fieldDefs: FieldDef[];
  fieldValues: Record<string, string>;
  script: { available: boolean; reason: string; text: string };
  leadTel: string | null;
  social: Record<"instagram" | "linkedin", Assist>;
};

const zones = [
  "",
  "UTC",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Istanbul",
  "Africa/Cairo",
  "Africa/Lagos",
  "Africa/Johannesburg",
  "Asia/Dubai",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Dhaka",
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Manila",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
  "America/Sao_Paulo",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
];
const channelOptions = [
  { value: "", label: "No preference" },
  { value: "email", label: "Email" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "phone", label: "Phone call" },
  { value: "instagram", label: "Instagram" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "in_person", label: "In person" },
];
const callOutcomes = [
  ["no_answer", "No answer"],
  ["voicemail", "Left voicemail"],
  ["spoke", "Spoke with them"],
  ["callback", "Asked for a call back"],
  ["interested", "Interested"],
  ["not_interested", "Not interested"],
  ["wrong_number", "Wrong number"],
].map(([value, label]) => ({ value, label }));
const meetingOutcomes = [
  ["scheduled", "Scheduled"],
  ["held", "Held"],
  ["rescheduled", "Rescheduled"],
  ["no_show", "No show"],
  ["cancelled", "Cancelled"],
].map(([value, label]) => ({ value, label }));
const outcomeLabel = (v: string) => [...callOutcomes, ...meetingOutcomes].find((o) => o.value === v)?.label ?? v;
const zoneOptions = (current: string) =>
  [...new Set([...zones, current])].map((z) => ({ value: z, label: z || "Not set" }));

function ContactForm({
  c,
  onSave,
  onCancel,
  label,
}: {
  c?: CrmContact;
  onSave: (v: Record<string, unknown>) => Promise<void>;
  onCancel?: () => void;
  label: string;
}) {
  return (
    <form
      className="crm-form"
      aria-label={label}
      onSubmit={(e) => {
        const form = e.currentTarget;
        const v = fields(e);
        void onSave({
          name: v.name,
          role: v.role,
          email: v.email,
          phone: v.phone,
          bestChannel: v.bestChannel,
          timezone: v.timezone,
          note: v.note,
          primary: !!v.primary || c?.is_primary === 1,
        }).then(() => !c && form.reset());
      }}
    >
      <Field name="name" label="Name" value={c?.name} required />
      <Field name="role" label="Role" value={c?.role} placeholder="Owner, manager…" />
      <Field name="email" label="Email" type="email" value={c?.email} />
      <Field name="phone" label="Phone" value={c?.phone} />
      <FormSelect name="bestChannel" label="Best channel" items={channelOptions} value={c?.best_channel ?? ""} />
      <FormSelect name="timezone" label="Time zone" items={zoneOptions(c?.timezone ?? "")} value={c?.timezone ?? ""} />
      <Field name="note" label="Note" value={c?.note} />
      {c?.is_primary !== 1 && (
        <label className="check">
          <input type="checkbox" name="primary" /> Make primary contact
        </label>
      )}
      <div className="crm-actions">
        <button className="primary">{c ? "Save contact" : "Add contact"}</button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function CrmTab({ l, reload }: Ctx) {
  const toast = useToast();
  const ask = useAsk();
  const url = "/api/studio/crm/leads/" + l.id;
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState("");
  const [kind, setKind] = useState<"call" | "meeting">("call");
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [merge, setMerge] = useState<{ keep: string; drop: string }>({ keep: "", drop: "" });
  const [preview, setPreview] = useState<{ keep: CrmContact; drop: CrmContact; result: CrmContact }>();
  const first = useRef(true);

  const load = useCallback(
    () =>
      fetch(url, { cache: "no-store" })
        .then((r) => readJson<Data>(r))
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load CRM details")),
    [url],
  );
  useEffect(() => {
    if (!first.current) return;
    first.current = false;
    void load();
  }, [load]);

  /** Runs one operation; the payload returned is the refreshed tab data. */
  const act = async (body: Record<string, unknown>, done = "Saved") => {
    try {
      setData(await post<Data>(url, body));
      toast(done);
      reload();
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
      return false;
    }
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied to clipboard");
    } catch {
      toast("Copy is blocked here. Select the text and copy it by hand.", { tone: "error" });
    }
  };

  if (error)
    return (
      <section>
        <div className="st-error" role="alert">
          <strong>Could not load CRM details</strong>
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      </section>
    );
  if (!data)
    return (
      <section aria-busy="true">
        <div className="ws-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      </section>
    );

  const contactOptions = [{ value: "", label: "No specific contact" }, ...data.contacts.map((c) => ({ value: c.id, label: c.name }))];
  const nameOf = (id: string | null) => data.contacts.find((c) => c.id === id)?.name;
  const mergeOptions = data.contacts.map((c) => ({ value: c.id, label: c.name }));

  return (
    <>
      <section aria-labelledby="crm-contacts">
        <h2 id="crm-contacts">Contacts</h2>
        <p className="crm-note">People at this business, each with a role, best channel and time zone. The lead&apos;s own email and phone stay on the Profile tab.</p>
        {data.contacts.length === 0 ? (
          <Empty title="No contacts yet">Add the owner or whoever answers the phone. The first contact becomes the primary one.</Empty>
        ) : (
          <ul className="crm-grid" aria-label="Contacts">
            {data.contacts.map((c) =>
              editing === c.id ? (
                <li key={c.id} className="crm-card" style={{ gridColumn: "1 / -1" }}>
                  <ContactForm
                    c={c}
                    label={`Edit ${c.name}`}
                    onCancel={() => setEditing("")}
                    onSave={async (v) => {
                      if (await act({ op: "contact.update", contactId: c.id, ...v }, "Contact saved")) setEditing("");
                    }}
                  />
                </li>
              ) : (
                <li key={c.id} className="crm-card">
                  <h3>
                    {c.name}
                    {c.is_primary === 1 && <span className="crm-badge">Primary</span>}
                  </h3>
                  <p>{[c.role, c.best_channel && "prefers " + (channelOptions.find((o) => o.value === c.best_channel)?.label ?? c.best_channel)].filter(Boolean).join(" · ") || "No role set"}</p>
                  {c.email && <p>{c.email}</p>}
                  {c.phone && <p>{c.phone}</p>}
                  {c.timezone && (
                    <small>
                      {c.timezone} · local time {c.localTime}
                    </small>
                  )}
                  {c.note && <small>{c.note}</small>}
                  <div className="crm-actions">
                    {c.tel && (
                      <a href={c.tel} aria-label={`Call ${c.name}`}>
                        <Phone size={14} aria-hidden="true" /> Call
                      </a>
                    )}
                    <button type="button" onClick={() => setEditing(c.id)} aria-label={`Edit ${c.name}`}>
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${c.name}`}
                      onClick={async () => {
                        if (await ask.confirm({ title: `Remove ${c.name}?`, body: "Calls and tasks logged for this person stay on the lead.", confirm: "Remove contact", tone: "danger" }))
                          void act({ op: "contact.delete", contactId: c.id }, "Contact removed");
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
        <details className="crm-add">
          <summary>Add a contact</summary>
          <ContactForm label="Add contact" onSave={async (v) => void (await act({ op: "contact.add", ...v }, "Contact added"))} />
        </details>
        {data.contacts.length > 1 && (
          <details>
            <summary>Merge two contacts</summary>
            <div className="crm-form">
              <FormSelect name="keep" label="Keep" items={[{ value: "", label: "Choose…" }, ...mergeOptions]} value={merge.keep} onChange={(v) => setMerge((m) => ({ ...m, keep: v }))} />
              <FormSelect name="drop" label="Merge in and remove" items={[{ value: "", label: "Choose…" }, ...mergeOptions]} value={merge.drop} onChange={(v) => setMerge((m) => ({ ...m, drop: v }))} />
              <div className="crm-actions">
                <button
                  type="button"
                  disabled={!merge.keep || !merge.drop || merge.keep === merge.drop}
                  onClick={async () => {
                    try {
                      setPreview(await post<NonNullable<typeof preview>>("/api/studio/crm", { op: "contact.mergePreview", leadId: l.id, keepId: merge.keep, dropId: merge.drop }));
                    } catch (e) {
                      toast(e instanceof Error ? e.message : "Could not preview", { tone: "error" });
                    }
                  }}
                >
                  Preview merge
                </button>
              </div>
            </div>
            {preview && (
              <div className="crm-preview" role="region" aria-label="Merge preview">
                <strong>
                  {preview.drop.name} will be merged into {preview.keep.name}
                </strong>
                <ul>
                  <li>Empty fields of {preview.keep.name} are filled from {preview.drop.name}; nothing is overwritten.</li>
                  <li>Calls and tasks of {preview.drop.name} move to {preview.keep.name}.</li>
                  <li>You can undo this from CRM → Merges.</li>
                </ul>
                <div className="crm-actions">
                  <button
                    className="primary"
                    type="button"
                    onClick={async () => {
                      if (await act({ op: "contact.merge", keepId: preview.keep.id, dropId: preview.drop.id, confirm: true }, "Contacts merged")) {
                        setPreview(undefined);
                        setMerge({ keep: "", drop: "" });
                      }
                    }}
                  >
                    Merge contacts
                  </button>
                  <button type="button" onClick={() => setPreview(undefined)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </details>
        )}
      </section>

      <section aria-labelledby="crm-calls">
        <h2 id="crm-calls">Calls and meetings</h2>
        <div className="mg-tabs" role="group" aria-label="Entry type">
          {(["call", "meeting"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
              Log a {k}
            </button>
          ))}
        </div>
        <form
          key={kind}
          className="crm-form"
          aria-label={`Log a ${kind}`}
          onSubmit={(e) => {
            const form = e.currentTarget;
            const v = fields(e);
            void act(
              {
                op: kind + ".log",
                outcome: v.outcome,
                contactId: v.contactId || null,
                durationMin: Number(v.durationMin) || 0,
                note: v.note,
                followUp: v.followUp,
                ...(kind === "meeting" ? { title: v.title || "Meeting" } : {}),
              },
              kind === "call" ? "Call logged" : "Meeting logged",
            ).then((ok) => ok && form.reset());
          }}
        >
          <FormSelect name="outcome" label="Outcome" items={kind === "call" ? callOutcomes : meetingOutcomes} value={kind === "call" ? "spoke" : "held"} />
          <FormSelect name="contactId" label="With" items={contactOptions} value="" />
          {kind === "meeting" && <Field name="title" label="Title" value="Meeting" />}
          <Field name="durationMin" label="Minutes" type="number" value={0} />
          <Field name="followUp" label="Follow up on" type="date" />
          <Field name="note" label="Note" type="area" />
          <div className="crm-actions">
            <button className="primary">Save {kind}</button>
          </div>
        </form>
        {data.interactions.length === 0 ? (
          <p className="ws-none">No calls or meetings logged yet.</p>
        ) : (
          <ul className="crm-log" aria-label="Calls and meetings">
            {data.interactions.map((i) => (
              <li key={i.id}>
                <span>
                  <strong>{i.kind === "call" ? "Call" : i.title || "Meeting"}</strong> · {outcomeLabel(i.outcome)}
                  {nameOf(i.contact_id) ? ` · ${nameOf(i.contact_id)}` : ""}
                  {i.duration_min ? ` · ${i.duration_min} min` : ""}
                  {i.note && <small style={{ display: "block", color: "#546581" }}>{i.note}</small>}
                </span>
                <time dateTime={i.ts} className="crm-ty">
                  {new Date(i.ts).toLocaleString()}
                </time>
                <button
                  type="button"
                  aria-label={`Delete ${i.kind} entry`}
                  onClick={async () => {
                    if (await ask.confirm({ title: "Delete this entry?", body: "The log entry is removed. Its line on the timeline stays.", confirm: "Delete", tone: "danger" }))
                      void act({ op: "interaction.delete", entryId: i.id }, "Entry deleted");
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="crm-script">
        <h2 id="crm-script">Call script</h2>
        {data.script.available ? (
          <>
            <pre className="crm-script" tabIndex={0} aria-label="Call script">
              {data.script.text}
            </pre>
            <div className="crm-actions">
              {data.leadTel && (
                <a href={data.leadTel} aria-label={`Call ${l.profile.name}`}>
                  <Phone size={14} aria-hidden="true" /> Call {l.profile.phone}
                </a>
              )}
              <button type="button" onClick={() => void copy(data.script.text)}>
                <Copy size={14} aria-hidden="true" /> Copy script
              </button>
            </div>
          </>
        ) : (
          <p className="crm-note">{data.script.reason}. {data.leadTel ? "" : "Add a phone number on the Profile tab to dial from here."}</p>
        )}
      </section>

      <section aria-labelledby="crm-social">
        <h2 id="crm-social">Instagram and LinkedIn, sent by you</h2>
        <p className="crm-note">Studio prepares the message and opens the profile. You send it yourself, then mark it as sent. Nothing is posted or automated.</p>
        <div className="crm-social">
          {(["instagram", "linkedin"] as const).map((ch) => {
            const a = data.social[ch];
            const name = ch === "instagram" ? "Instagram" : "LinkedIn";
            const text = texts[ch] ?? a.text;
            return (
              <div key={ch} className="crm-card">
                <h3>{name}</h3>
                {a.available ? (
                  <>
                    <label>
                      <span className="crm-ty">{name} message</span>
                      <textarea value={text} maxLength={3000} onChange={(e) => setTexts((t) => ({ ...t, [ch]: e.target.value }))} />
                    </label>
                    <div className="crm-actions">
                      <button type="button" onClick={() => void copy(text)}>
                        <Copy size={14} aria-hidden="true" /> Copy message
                      </button>
                      {a.profileUrl ? (
                        <a href={a.profileUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={14} aria-hidden="true" /> Open {name} profile
                        </a>
                      ) : (
                        <small>No verified {name} profile link. Add it as the social address on the Profile tab.</small>
                      )}
                      <button
                        type="button"
                        className="primary"
                        disabled={!text.trim()}
                        onClick={async () => {
                          if (await ask.confirm({ title: `Mark as sent on ${name}?`, body: "Only confirm after you have really sent it. This adds it to the timeline and counts as outreach.", confirm: "Mark as sent" }))
                            void act({ op: "social.sent", channel: ch, text }, `Recorded as sent on ${name}`);
                        }}
                      >
                        Mark as sent
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="crm-note">{a.reason}.</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="crm-fields">
        <h2 id="crm-fields">Custom fields</h2>
        {data.fieldDefs.length === 0 ? (
          <Empty title="No custom fields defined">Create fields such as budget band or renewal date under CRM → Fields.</Empty>
        ) : (
          <form
            key={JSON.stringify(data.fieldValues)}
            className="crm-form"
            aria-label="Custom fields"
            onSubmit={(e) => {
              const v = fields(e);
              void act({ op: "fields.set", values: Object.fromEntries(data.fieldDefs.map((d) => [d.id, String(v["f_" + d.id] ?? "")])) }, "Fields saved");
            }}
          >
            {data.fieldDefs.map((d) =>
              d.kind === "select" ? (
                <FormSelect key={d.id} name={"f_" + d.id} label={d.name} items={[{ value: "", label: "Not set" }, ...d.options.map((o) => ({ value: o, label: o }))]} value={data.fieldValues[d.id] ?? ""} />
              ) : (
                <Field key={d.id} name={"f_" + d.id} label={d.name} type={d.kind === "number" ? "number" : d.kind === "date" ? "date" : "text"} value={data.fieldValues[d.id] ?? ""} />
              ),
            )}
            <div className="crm-actions">
              <button className="primary">Save fields</button>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
