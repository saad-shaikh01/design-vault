"use client";
import Link from "next/link";
import { useState } from "react";
import type { MessageRow } from "../../../../lib/studio/messaging/messages";
import type { Template } from "../../../../lib/studio/messaging/templates";
import type { messagingStatus } from "../../../../lib/studio/messaging/api";
import { post } from "../../client";
import { useToast } from "../../toast";
import { Empty, FormSelect } from "../../ui";
import { api, MessageCard } from "../../outbox/message-card";
import { useSendMode } from "../../mode";

const remembered = new Map<string, "email" | "whatsapp">();
export type LeadMessaging = {
  messages: MessageRow[];
  messaging: ReturnType<typeof messagingStatus>;
  templates: Template[];
};

/** Drafts for this lead: create from a template, then edit, approve, schedule and send (mock) inline. */
export function LeadMessages({
  leadId,
  data,
  reload,
  canDraft,
  optIn,
}: {
  leadId: string;
  data: LeadMessaging;
  reload: () => void;
  canDraft: boolean;
  optIn?: { at: string; note: string };
}) {
  const toast = useToast();
  const sendMode = useSendMode();
  // the workspace remounts this view whenever the lead is saved, so the chosen channel is remembered per lead
  const [channel, pick] = useState<"email" | "whatsapp">(() => remembered.get(leadId) ?? "email");
  const setChannel = (c: "email" | "whatsapp") => {
    remembered.set(leadId, c);
    pick(c);
  };
  const options = data.templates.filter((t) => t.channel === channel);
  const [template, setTemplate] = useState("");
  const chosen = options.find((t) => t.id === template)?.id ?? options[0]?.id ?? "";
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try {
      await post(api, { op: "create", leadId, channel, templateId: chosen });
      toast("Draft created. Review it, then approve.");
      reload();
      window.dispatchEvent(new Event("studio:changed"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create the draft", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const blocked = data.messaging.ready[channel];
  return (
    <section className="mg-lead-box" aria-labelledby="lm-title">
      <div>
        <h2 id="lm-title">Drafts and approvals</h2>
        <p>
          Create a draft from a template, check it, approve it, then send. {sendMode === "live" ? <>Email is in <strong>live mode</strong>: sent emails reach the business.</> : <>Provider is in <strong>mock mode</strong>: nothing is delivered to the business.</>}
          {blocked.length > 0 && (
            <>
              {" "}
              Sending is blocked until {blocked.join(" and ")} {blocked.length > 1 ? "are" : "is"} set in <Link href="/studio/settings">Settings</Link>.
            </>
          )}
        </p>
      </div>
      <div className="mg-bar">
        <FormSelect
          key={channel}
          name="channel"
          label="Channel"
          items={[
            { value: "email", label: "Email" },
            { value: "whatsapp", label: "WhatsApp" },
          ]}
          value={channel}
          onChange={(v) => {
            setChannel(v as typeof channel);
            setTemplate("");
          }}
        />
        <FormSelect
          key={channel + options.map((o) => o.id).join()}
          name="template"
          label="Template"
          items={options.length ? options.map((t) => ({ value: t.id, label: t.name })) : [{ value: "", label: "No templates" }]}
          value={chosen}
          onChange={setTemplate}
        />
        <button type="button" className="primary" disabled={busy || !canDraft || !chosen} onClick={() => void create()}>
          Create draft
        </button>
      </div>
      {channel === "whatsapp" && <WhatsappConsent leadId={leadId} optIn={optIn} mode={data.messaging.whatsapp.mode} reload={reload} />}
      {!canDraft && <p className="mg-invalid">Do-not-contact leads cannot be drafted.</p>}
      {data.messages.length ? (
        <ul className="mg-list" aria-label="Drafts for this lead">
          {data.messages.map((m) => (
            <MessageCard key={m.id} m={m} changed={reload} hideLead />
          ))}
        </ul>
      ) : (
        <Empty title="No drafts for this lead yet">Create a draft above. Approving and sending happens here or in the Outbox.</Empty>
      )}
      <Link href={"/studio/outbox?status=draft&lead=" + leadId}>Open in Outbox</Link>
      <Link href={"/studio/inbox?tab=answered&lead=" + leadId}>Replies in Inbox</Link>
      <Link href={"/studio/inbox?log=" + leadId}>Log a reply</Link>
    </section>
  );
}

/** Records whether this person agreed to WhatsApp messages. The Cloud API refuses to send without it. */
function WhatsappConsent({
  leadId,
  optIn,
  mode,
  reload,
}: {
  leadId: string;
  optIn?: { at: string; note: string };
  mode: "mock" | "assisted" | "cloud";
  reload: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  async function save(on: boolean) {
    setBusy(true);
    try {
      const r = await post<{ message: string }>("/api/studio/messaging", { op: "opt-in", leadId, optIn: on, note });
      toast(r.message);
      setNote("");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mg-consent" aria-labelledby="wc-title">
      <h3 id="wc-title">WhatsApp consent</h3>
      {optIn ? (
        <>
          <p>
            Opted in on {new Date(optIn.at).toLocaleDateString(undefined, { dateStyle: "medium" })}
            {optIn.note ? `: ${optIn.note}` : ""}.
          </p>
          <div className="mg-actions">
            <button type="button" disabled={busy} onClick={() => void save(false)}>
              Withdraw opt-in
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            {mode === "cloud"
              ? "The WhatsApp Cloud API only delivers to people who agreed to hear from you (or wrote to you first). Record how they agreed before sending."
              : "Optional in assisted mode, where you press Send yourself. Record it if the person agreed to WhatsApp messages; the Cloud API needs it."}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save(true);
            }}
          >
            <label>
              How did they agree? (optional)
              <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. asked me to message them on WhatsApp" />
            </label>
            <button disabled={busy}>Record opt-in</button>
          </form>
        </>
      )}
    </section>
  );
}
