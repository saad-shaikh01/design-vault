import { adapterFor, mockOutbox, type Message } from "./adapter";
import { addressProblem, cleanHeader, fromHeader, htmlFromText } from "./email";
import { logSend } from "./log";
import { getSettings, missingSettings } from "./settings";

let last = 0;
/**
 * "Send a test email to myself": goes through the adapter that is in force (mock unless real sending is on)
 * but to the owner's own address only: the from or reply-to address in settings. Skips lead guards on purpose.
 */
export async function sendTestEmail(to: string, origin: string, now = new Date()) {
  const s = getSettings();
  const addr = to.trim().toLowerCase();
  const bad = addressProblem(addr);
  if (bad) throw Error(bad);
  if (addr !== s.fromEmail && addr !== s.replyTo)
    throw Error("Test emails only go to your own from or reply-to address");
  const missing = missingSettings("email", s);
  if (missing.length) throw Error("Settings incomplete: " + missing.join(", "));
  if (Date.now() - last < 5000) throw Error("Wait a few seconds between test emails");
  last = Date.now();
  const adapter = adapterFor("email");
  const url = origin + "/u/test";
  const text =
    "This is a test email from DesignVault Studio.\n\nIf you can read this, the provider settings work. Real leads receive their own message with the same footer and headers.\n\n--\n" +
    s.sender + "\n" + s.postalAddress + "\nUnsubscribe: " + url;
  const msg = { id: "test-" + now.getTime(), channel: "email" } as Message;
  const r = await adapter.send(msg, {
    to: addr,
    subject: cleanHeader("Studio test email"),
    text,
    html: htmlFromText(text),
    sender: s.sender,
    postalAddress: s.postalAddress,
    unsubscribeUrl: url,
    from: s.fromEmail ? fromHeader(s.sender, s.fromEmail) : undefined,
    replyTo: s.replyTo || undefined,
    headers: { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  });
  logSend("test", `${adapter.id} · test email to ${addr}`, { channel: "email" }, now);
  return { providerId: r.providerId, adapter: adapter.id, delivered: adapter.id !== "mock", mockCount: mockOutbox().length };
}
