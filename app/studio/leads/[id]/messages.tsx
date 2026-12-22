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
}: {
  leadId: string;
  data: LeadMessaging;
  reload: () => void;
  canDraft: boolean;
}) {
  const toast = useToast();
  const sendMode = useSendMode();
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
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
    </section>
  );
}
