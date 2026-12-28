import { ImapFlow } from "imapflow";
import { cleanLine } from "./clean";
import { ingestBounce } from "./delivery";
import { ingestInbound } from "./intake";
import { parseRaw } from "./parse";
import { getInbox, saveInbox } from "./settings";
import { getSettings } from "../messaging/settings";
import { logSend } from "../messaging/log";

/**
 * Optional, read-only mailbox reader (off by default). It only reads: the mailbox is opened read-only, nothing is
 * flagged, moved or deleted. Credentials come from the server environment (STUDIO_IMAP_*) and never reach the
 * database, the logs or the browser. All network access goes through an injectable transport; tests use fakes.
 */
export type ImapConfig = { host: string; port: number; secure: boolean; user: string; pass: string };
export type FetchedMail = { uid: number; source: Buffer | string };
export type ImapTransport = {
  fetchNew(opts: { mailbox: string; afterUid: number; uidValidity: number; sinceDays: number; limit: number }): Promise<{
    uidValidity: number;
    messages: FetchedMail[];
  }>;
};

let override: ImapTransport | undefined;
/** Tests inject a fake mailbox here. Call with no argument to restore the real transport. */
export const setImapTransport = (t?: ImapTransport) => {
  override = t;
};

export function imapConfig(env: Record<string, string | undefined> = process.env): ImapConfig | null {
  const host = env.STUDIO_IMAP_HOST?.trim();
  const user = env.STUDIO_IMAP_USER?.trim();
  const pass = env.STUDIO_IMAP_PASS;
  if (!host || !user || !pass) return null;
  const port = Number(env.STUDIO_IMAP_PORT) || 993;
  const secure = env.STUDIO_IMAP_SECURE ? /^(1|true|yes)$/i.test(env.STUDIO_IMAP_SECURE) : port === 993;
  return { host, port, secure, user, pass };
}
/** Names of the variables still missing, never values. */
export const imapMissing = (env: Record<string, string | undefined> = process.env) =>
  ["STUDIO_IMAP_HOST", "STUDIO_IMAP_USER", "STUDIO_IMAP_PASS"].filter((k) => !env[k]?.trim());

function realTransport(cfg: ImapConfig): ImapTransport {
  return {
    async fetchNew({ mailbox, afterUid, uidValidity, sinceDays, limit }) {
      const client = new ImapFlow({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: { user: cfg.user, pass: cfg.pass },
        logger: false,
        socketTimeout: 60000,
      });
      client.on("error", () => {
        /* surfaced through the rejected promise below, without the server text */
      });
      await client.connect();
      try {
        const lock = await client.getMailboxLock(mailbox, { readOnly: true });
        try {
          const box = client.mailbox;
          const validity = box && typeof box === "object" ? Number(box.uidValidity ?? 0) : 0;
          const reset = uidValidity !== 0 && validity !== uidValidity;
          const from = reset ? 0 : afterUid;
          let uids: number[];
          if (from > 0) {
            const found = await client.search({ uid: `${from + 1}:*` }, { uid: true });
            uids = (found || []).filter((u) => u > from);
          } else {
            const found = await client.search({ since: new Date(Date.now() - sinceDays * 86400000) }, { uid: true });
            uids = found || [];
          }
          uids = uids.sort((a, b) => a - b).slice(0, limit);
          const messages: FetchedMail[] = [];
          if (uids.length)
            for await (const msg of client.fetch(uids.join(","), { uid: true, source: true }, { uid: true }))
              if (msg.source) messages.push({ uid: msg.uid, source: msg.source });
          return { uidValidity: validity, messages };
        } finally {
          lock.release();
        }
      } finally {
        await client.logout().catch(() => undefined);
      }
    },
  };
}

export type PollResult = {
  skipped?: "off" | "not_configured";
  fetched: number;
  stored: number;
  duplicates: number;
  unmatched: number;
  bounces: number;
  ignored: number;
  errors: number;
};
const empty = (): PollResult => ({ fetched: 0, stored: 0, duplicates: 0, unmatched: 0, bounces: 0, ignored: 0, errors: 0 });

/** One read-only pass over the mailbox. Safe to call repeatedly: UIDs and Message-IDs both prevent double handling. */
export async function pollInbox(opts: { now?: Date; limit?: number; env?: Record<string, string | undefined> } = {}): Promise<PollResult> {
  const now = opts.now ?? new Date();
  const st = getInbox();
  const r = empty();
  if (!st.imapEnabled) return { ...r, skipped: "off" };
  const cfg = imapConfig(opts.env);
  const transport = override ?? (cfg ? realTransport(cfg) : undefined);
  if (!transport) return { ...r, skipped: "not_configured" };
  const own = getSettings().fromEmail.toLowerCase();
  try {
    const got = await transport.fetchNew({
      mailbox: st.mailbox,
      afterUid: st.lastUid,
      uidValidity: st.uidValidity,
      sinceDays: 7,
      limit: opts.limit ?? 200,
    });
    const reset = st.uidValidity !== 0 && got.uidValidity !== st.uidValidity;
    let lastUid = reset ? 0 : st.lastUid;
    for (const m of got.messages.sort((a, b) => a.uid - b.uid)) {
      r.fetched++;
      try {
        const mail = await parseRaw(m.source);
        if (mail.bounce) {
          r.bounces += ingestBounce(mail.bounce, now);
        } else if (own && mail.from === own) {
          r.ignored++; // our own copy
        } else if (!mail.from) {
          r.ignored++;
        } else {
          const res = ingestInbound(
            {
              channel: "email",
              source: "imap",
              from: mail.from,
              subject: mail.subject,
              text: mail.text,
              externalId: mail.rfcId || `imap-${got.uidValidity}-${m.uid}`,
              inReplyTo: mail.inReplyTo,
              references: mail.references,
              receivedAt: mail.date,
              autoReply: mail.autoReply,
            },
            now,
          );
          if (res.status === "stored") r.stored++;
          else if (res.status === "duplicate") r.duplicates++;
          else r.unmatched++;
        }
      } catch {
        r.errors++;
      }
      lastUid = Math.max(lastUid, m.uid);
    }
    saveInbox({ uidValidity: got.uidValidity || st.uidValidity, lastUid, lastPollAt: now.toISOString(), lastError: "", lastCount: r.fetched });
    if (r.fetched) logSend("imap_poll", `${r.fetched} read · ${r.stored} replies · ${r.bounces} bounces · ${r.unmatched} unmatched`, {}, now);
  } catch (e) {
    // never echo server text: it can contain the user name
    const msg = cleanLine(e instanceof Error ? e.message : "Mailbox check failed", 120);
    saveInbox({ lastPollAt: now.toISOString(), lastError: cfg ? msg.split(cfg.user).join("***").split(cfg.pass).join("***") : msg });
    r.errors++;
  }
  return r;
}
