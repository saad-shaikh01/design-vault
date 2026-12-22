"use client";
import { useState, type FormEvent } from "react";
import type { Lead } from "../../../../lib/studio/model";
import { channels, draft } from "../../../../lib/studio/outreach";
import { Engine, type Providers } from "../../integrations";
import { endpoint, type Run } from "../../client";
import { Field, FormSelect, fields } from "../../ui";

export function Outreach({
  providers,
  l,
  run,
  origin,
  sender,
}: {
  l: Lead;
  run: Run;
  origin: string;
  sender: string;
  providers: Providers;
}) {
  const [channel, set] = useState("Email");
  const msg = draft(l, channel, origin, sender);
  const [working, spin] = useState(false),
    [problem, report] = useState("");
  async function rewrite(e: FormEvent<HTMLFormElement>) {
    const { engine } = fields(e);
    report("");
    if (engine === "local") {
      edit(msg.body);
      title(msg.subject);
      return;
    }
    spin(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "rewrite",
          id: l.id,
          version: l.version,
          engine,
          channel,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Check provider settings");
      title(result.subject);
      const hello =
        "Hi " +
        (l.share!.profile.contact || l.share!.profile.name + " team") +
        ",";
      const end = ["Call", "Video"].includes(channel)
        ? ""
        : "\n\n" +
          origin +
          "/p/" +
          l.share!.token +
          "\n\n" +
          sender +
          "\nIf you prefer no follow-up, just let me know.";
      edit(hello + "\n\n" + result.body + end);
    } catch (err) {
      report(err instanceof Error ? err.message : "Draft failed");
    } finally {
      spin(false);
    }
  }
  const [body, edit] = useState(msg.body);
  const [subject, title] = useState(msg.subject);
  const email = l.profile.email;
  const [now] = useState(Date.now);
  return (
    <section>
      <h2>Prepare a message</h2>
      <p>
        Check every claim, contact permission and local outreach rules. Record
        the send after delivery.
      </p>
      <FormSelect
        name="channel"
        label="Channel"
        items={channels}
        value={channel}
        disabled={working}
        onChange={(v) => {
          set(v);
          const next = draft(l, v, origin, sender);
          edit(next.body);
          title(next.subject);
        }}
      />
      <form className="split" onSubmit={rewrite}>
        <Engine providers={providers} />
        <button disabled={working}>
          {working ? "Drafting…" : "Generate message"}
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <label>
        Subject
        <input value={subject} onChange={(e) => title(e.target.value)} />
      </label>
      <label>
        Message
        <textarea
          className="letter"
          value={body}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <div className="actions">
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(body);
            } catch {
              window.prompt("Copy", body);
            }
          }}
        >
          Copy message
        </button>
        {email && ["Email", "Follow-up"].includes(channel) && (
          <a
            href={
              "mailto:" +
              encodeURIComponent(email) +
              "?subject=" +
              encodeURIComponent(subject) +
              "&body=" +
              encodeURIComponent(body)
            }
          >
            Open mail app ↗
          </a>
        )}
        {channel === "WhatsApp" && l.profile.phone && (
          <a
            target="_blank"
            rel="noreferrer"
            href={
              "https://wa.me/" +
              l.profile.phone.replace(/\D/g, "") +
              "?text=" +
              encodeURIComponent(body)
            }
          >
            Open WhatsApp ↗
          </a>
        )}
      </div>
      <form
        className="split"
        onSubmit={(e) => void run("sent", { ...fields(e), channel, body })}
      >
        <Field
          name="follow"
          label="Follow up on"
          type="date"
          value={
            l.follow || new Date(now + 3 * 86400000).toISOString().slice(0, 10)
          }
        />
        <button className="primary">Record as sent</button>
      </form>
    </section>
  );
}
