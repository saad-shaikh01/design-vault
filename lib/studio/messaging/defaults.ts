/** Default templates, converted from the drafts in lib/studio/outreach.ts. */
export type TemplateSeed = {
  id: string;
  name: string;
  channel: "email" | "whatsapp";
  kind: "first" | "followup";
  subject: string;
  body: string;
};
const close = "{{sender}}\n";
export const defaultTemplates: TemplateSeed[] = [
  {
    id: "default-email-first",
    name: "Website concept · first email",
    channel: "email",
    kind: "first",
    subject: "A website concept for {{business}}",
    body:
      "Hi {{contact}},\n\n{{finding}}\n\nI made a website concept for {{business}} so visitors can find what they need quickly.\n{{pitch_link}}\n\nWould a short walkthrough be useful?\n\n" +
      close +
      "If you prefer no follow-up, just let me know or unsubscribe: {{unsubscribe_link}}",
  },
  {
    id: "default-email-followup",
    name: "Website concept · follow-up email",
    channel: "email",
    kind: "followup",
    subject: "Re: A website concept for {{business}}",
    body:
      "Hi {{contact}},\n\nDid you get a chance to review the {{business}} concept? {{pitch_link}}\nWhat would you change first?\n\n" +
      close +
      "If you prefer no follow-up, just let me know or unsubscribe: {{unsubscribe_link}}",
  },
  {
    id: "default-whatsapp-first",
    name: "Website concept · first WhatsApp",
    channel: "whatsapp",
    kind: "first",
    subject: "",
    body:
      "Hi {{contact}}, I made a website concept for {{business}} so visitors can find what they need quickly. Would love your thoughts. {{pitch_link}}\n\n" +
      close +
      "If you prefer no follow-up, just let me know.",
  },
  {
    id: "default-whatsapp-followup",
    name: "Website concept · follow-up WhatsApp",
    channel: "whatsapp",
    kind: "followup",
    subject: "",
    body:
      "Hi {{contact}}, did you get a chance to review the {{business}} concept? {{pitch_link}}\nWhat would you change first?\n\n" +
      close +
      "If you prefer no follow-up, just let me know.",
  },
];

/** Final step of the default "Demo outreach" sequence (seeded by migration 7). */
export const lastNote: TemplateSeed = {
  id: "default-email-last",
  name: "Website concept · last note",
  channel: "email",
  kind: "followup",
  subject: "Closing the loop on {{business}}",
  body:
    "Hi {{contact}},\n\nI will stop here so I do not fill your inbox. The concept for {{business}} stays available for now: {{pitch_link}}\nIf the timing changes, just reply to this email.\n\n" +
    close +
    "If you prefer no follow-up, just let me know or unsubscribe: {{unsubscribe_link}}",
};
