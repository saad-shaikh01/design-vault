import type { Lead } from "./model";
export const channels = [
  "Email",
  "Follow-up",
  "Instagram",
  "LinkedIn",
  "WhatsApp",
  "Call",
  "Video",
];
export function draft(
  l: Lead,
  channel: string,
  origin: string,
  sender: string,
) {
  const s = l.share;
  if (!s || l.blocked || s.expires <= Date.now())
    throw Error("Publish a current pitch first");
  const p = s.profile,
    link = origin + "/p/" + s.token,
    hello = "Hi " + (p.contact || p.name + " team") + ",";
  const topic = p.services.split(/,|\n/)[0] || p.industry || "your services";
  const finding = s.audit?.findings[0];
  const why = finding
    ? "While reviewing your website, I noted the following. " + finding
    : p.state === "Missing" || p.state === "Social only"
      ? "I couldn't find a dedicated website for " + p.name + "."
      : "I sketched a different way to present " +
        topic +
        (p.city ? " in " + p.city : "") +
        ".";
  const idea =
    "I made a website concept for " +
    p.name +
    " so visitors can explore " +
    topic +
    " and find “" +
    s.demo.cta +
    "” quickly.";
  const end =
    "\n\n" + sender + "\nIf you prefer no follow-up, just let me know.";
  const subject = "A website concept for " + p.name;
  let body =
    hello +
    "\n\n" +
    why +
    "\n\n" +
    idea +
    "\n" +
    link +
    "\n\nWould a short walkthrough be useful?" +
    end;
  if (channel === "Follow-up")
    body =
      hello +
      "\n\nDid you get a chance to review the " +
      p.name +
      " concept? " +
      link +
      "\nWhat would you change first?" +
      end;
  if (["Instagram", "LinkedIn", "WhatsApp"].includes(channel))
    body = hello + " " + idea + " Would love your thoughts. " + link + end;
  if (channel === "Call")
    body =
      hello +
      " this is " +
      sender +
      ". Is this a good time? " +
      why +
      " " +
      idea +
      " May I send you a private preview?";
  if (channel === "Video")
    body =
      hello +
      " " +
      why +
      "\n[Show homepage] " +
      s.demo.headline +
      "\n[Open services] Here’s where customers explore " +
      topic +
      ".\n[Open contact] The next step is “" +
      s.demo.cta +
      "”. Would you like to talk through it?";
  return { subject, body };
}
