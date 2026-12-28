import { adapterFor, type Message } from "../messaging/adapter";
import { getSettings as messaging } from "../messaging/settings";
import type { NotifySettings } from "./settings";
import type { Alert } from "./types";

/**
 * Outgoing channels behind an interface. Tests (and anything running without real credentials)
 * replace them with fakes through setTransports; nothing here talks to a service on import.
 */
export interface Transport {
  /** null when the channel can be used, otherwise the plain-language reason it cannot */
  ready(s: NotifySettings): string | null;
  send(alert: Alert, s: NotifySettings): Promise<void>;
}
export type ExternalChannel = "email" | "telegram";

let fetcher: typeof fetch | undefined;
/** Tests inject a fake fetch for the Telegram transport. */
export const setTelegramFetch = (f: typeof fetch | undefined) => {
  fetcher = f;
};

/** Owner alert email. Goes through the email adapter in force: the Mock unless real sending is on in Settings. */
export const emailTransport: Transport = {
  ready: (s) => (s.email ? null : "No alert email address set"),
  async send(a, s) {
    const m = messaging();
    const text = `${a.body}\n\n(Studio alert to the owner. Nothing in it is sent to a lead.)`;
    await adapterFor("email").send({ id: "notify-" + a.id, channel: "email" } as Message, {
      to: s.email,
      subject: `[Studio] ${a.title}`,
      text,
      html: undefined,
      sender: m.sender,
      postalAddress: m.postalAddress,
      unsubscribeUrl: "",
      from: m.fromEmail || undefined,
      replyTo: undefined,
      headers: { "X-Studio-Alert": a.type },
    });
  },
};

/** Telegram bot API. The token comes only from TELEGRAM_BOT_TOKEN; without it the channel reports "not configured". */
export const telegramTransport: Transport = {
  ready: (s) =>
    !process.env.TELEGRAM_BOT_TOKEN
      ? "TELEGRAM_BOT_TOKEN is not set on the server"
      : !s.telegramChatId
        ? "No Telegram chat id set"
        : process.env.VITEST && !fetcher
          ? "Real Telegram calls are disabled in tests"
          : null,
  async send(a, s) {
    const f = fetcher ?? fetch;
    const res = await f(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: s.telegramChatId, text: `${a.title}\n${a.body}`.slice(0, 3500), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw Error(`Telegram answered ${res.status}`);
  },
};

let override: Partial<Record<ExternalChannel, Transport>> = {};
export const setTransports = (t: Partial<Record<ExternalChannel, Transport>>) => {
  override = t;
};
export const transportFor = (c: ExternalChannel): Transport => override[c] ?? (c === "email" ? emailTransport : telegramTransport);
