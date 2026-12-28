"use client";
import { useState } from "react";
import type { sources as sourcesFn } from "../../../lib/studio/inbox/api";
import { post } from "../client";
import { useToast } from "../toast";
import { api } from "./shared";

type Sources = ReturnType<typeof sourcesFn>;
const ago = (iso: string) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");

/** Where replies come from. Shows which server settings are present by name only; values never reach the browser. */
export function Sources({ sources, changed }: { sources: Sources; changed: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  async function run(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await post<{ message: string }>(api, body);
      toast(r.message);
      changed();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const i = sources.imap;
  return (
    <details className="ib-sources">
      <summary>Reply sources</summary>
      <ul>
        <li>
          <strong>Log a reply</strong>
          <span>Always on. Use it for anything that reached you outside Studio.</span>
        </li>
        <li>
          <strong>Mailbox (IMAP, read-only)</strong>
          <span>
            {i.configured
              ? `Server settings found. Studio only reads: it never deletes, moves or marks mail. Last check: ${ago(i.lastPollAt)}${i.lastError ? ` (${i.lastError})` : i.lastPollAt ? ` · ${i.lastCount} read` : ""}.`
              : `Not configured. Set ${i.missingEnv.join(", ")} on the server to allow it.`}
          </span>
          <span className="ib-actions">
            <label className="mg-check">
              <input type="checkbox" checked={i.enabled} disabled={busy || (!i.configured && !i.enabled)} onChange={(e) => void run({ op: "settings", imapEnabled: e.target.checked })} />
              <span>Read my mailbox for replies and bounces</span>
            </label>
            <button type="button" disabled={busy || !i.enabled} onClick={() => void run({ op: "poll" })}>
              Check now
            </button>
          </span>
        </li>
        <li>
          <strong>Resend webhook</strong>
          <span>
            {sources.resend.configured ? "Signing secret found." : "Off until RESEND_WEBHOOK_SECRET is set on the server."} Add <code>{origin}{sources.resend.path}</code> in Resend for delivery, bounce, complaint and inbound events.
          </span>
        </li>
        <li>
          <strong>WhatsApp webhook</strong>
          <span>
            {sources.whatsapp.configured ? "App secret and verify token found." : `Off until ${[!sources.whatsapp.secret && "WHATSAPP_APP_SECRET", !sources.whatsapp.verifyToken && "WHATSAPP_VERIFY_TOKEN"].filter(Boolean).join(" and ")} ${sources.whatsapp.secret || sources.whatsapp.verifyToken ? "is" : "are"} set on the server.`} Use <code>{origin}{sources.whatsapp.path}</code> as the callback URL.
          </span>
        </li>
      </ul>
      <p className="ib-hint">Webhook requests are accepted only with a valid signature. Message text from outside is shown as plain text and is never acted on.</p>
    </details>
  );
}
