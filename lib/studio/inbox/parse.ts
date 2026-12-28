import { simpleParser } from "mailparser";
import { addressOf, cleanBody, cleanLine } from "./clean";

/** A message from a mailbox, reduced to the few fields Studio uses. Raw HTML is never kept. */
export type InboundEmail = {
  rfcId: string;
  inReplyTo: string;
  references: string[];
  from: string;
  subject: string;
  text: string;
  date: Date;
  /** Sent by a machine (out-of-office, mailing list): never counts as a human reply. */
  autoReply: boolean;
  /** Delivery status notification: not a reply. */
  bounce: null | { kind: "hard" | "soft"; recipients: string[]; status: string; detail: string; studioIds: string[] };
};

const strip = (v?: string | null) => (v ?? "").replace(/^[\s<]+|[\s>]+$/g, "");
const ids = (v: unknown): string[] =>
  (Array.isArray(v) ? v.join(" ") : typeof v === "string" ? v : "")
    .split(/[\s,]+/)
    .map(strip)
    .filter(Boolean);

const DSN_SUBJECT = /(undeliver|delivery status notification|returned mail|mail delivery (failed|failure|subsystem)|failure notice|delivery failure|could not be delivered|message not delivered)/i;

/** RFC 3464 status code to a bounce kind: addresses that do not exist are hard, full mailboxes and policy blocks are soft. */
export function bounceKind(status: string, action = ""): "hard" | "soft" | "ignore" {
  if (/delayed|delivered|relayed|expanded/i.test(action)) return "ignore";
  const m = /^([245])\.(\d{1,3})\.(\d{1,3})/.exec(status.trim());
  if (!m) return /failed/i.test(action) ? "hard" : "soft";
  if (m[1] === "2") return "ignore";
  if (m[1] === "4") return "soft";
  if (m[2] === "2" && m[3] === "2") return "soft"; // mailbox full
  if (m[2] === "7") return "soft"; // blocked by policy or reputation, the address itself may be fine
  return "hard";
}

/** Parses an RFC 822 message. Throws only on input that is not an email at all. */
export async function parseRaw(source: Buffer | string): Promise<InboundEmail> {
  const mail = await simpleParser(source, { skipImageLinks: true, skipHtmlToText: false });
  const h = mail.headers;
  const get = (k: string) => {
    const v = h.get(k);
    return typeof v === "string" ? v : v == null ? "" : String(typeof v === "object" && "text" in (v as object) ? (v as { text: string }).text : v);
  };
  const from = addressOf(mail.from?.value?.[0]?.address ?? "") || addressOf(mail.from?.text ?? "");
  const subject = cleanLine(mail.subject ?? "");
  const autoSubmitted = get("auto-submitted").toLowerCase();
  const precedence = get("precedence").toLowerCase();
  const autoReply =
    (!!autoSubmitted && autoSubmitted !== "no") ||
    /auto_reply|auto-reply|bulk|junk|list/.test(precedence) ||
    !!get("x-autoreply") ||
    !!get("x-autorespond") ||
    !!get("list-unsubscribe") ||
    get("x-auto-response-suppress") !== "";
  const text = cleanBody(mail.text ?? "", typeof mail.html === "string" ? mail.html : "");
  const out: InboundEmail = {
    rfcId: strip(mail.messageId),
    inReplyTo: strip(mail.inReplyTo),
    references: ids(mail.references),
    from,
    subject,
    text,
    date: mail.date && !Number.isNaN(mail.date.getTime()) ? mail.date : new Date(),
    autoReply,
    bounce: null,
  };

  const report = mail.attachments.find((a) => /delivery-status/i.test(a.contentType));
  const looksLikeDsn =
    !!report ||
    /multipart\/report/i.test(get("content-type")) ||
    (/^(mailer-daemon|postmaster)@/.test(from) && DSN_SUBJECT.test(subject)) ||
    (/^(mailer-daemon)@/.test(from));
  if (looksLikeDsn) {
    const blob = (report ? report.content.toString("utf8") : "") + "\n" + (mail.text ?? "");
    const recipients = [
      ...new Set(
        [...blob.matchAll(/(?:final|original)-recipient:\s*(?:rfc822;)?\s*<?([^\s<>;]+@[^\s<>;]+)>?/gi)].map((m) => addressOf(m[1])),
      ),
    ].filter(Boolean);
    const status = /^status:\s*([245]\.\d{1,3}\.\d{1,3})/im.exec(blob)?.[1] ?? /\b([245]\.\d{1,3}\.\d{1,3})\b/.exec(blob)?.[1] ?? "";
    const action = /^action:\s*(\w+)/im.exec(blob)?.[1] ?? "";
    const kind = bounceKind(status, action);
    // our own Message-ID of the bounced message is quoted in the report
    const studioIds = [...new Set([...(blob + "\n" + (mail.attachments.map((a) => a.content.toString("utf8")).join("\n"))).matchAll(/studio\.([0-9a-f-]{36})@/gi)].map((m) => m[1].toLowerCase()))];
    const detail = cleanLine(/diagnostic-code:\s*([^\n]+)/i.exec(blob)?.[1] ?? subject, 300);
    if (kind !== "ignore") out.bounce = { kind, recipients, status, detail, studioIds };
    else out.autoReply = true;
  }
  return out;
}
