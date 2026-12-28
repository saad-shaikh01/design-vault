import { pitchLine } from "../sourcing/diagnose";
import type { Lead } from "../model";

/** Template variables. Anything else inside {{…}} is a validation error, never blank text. */
export const VARIABLES = [
  "contact",
  "business",
  "city",
  "industry",
  "pitch_link",
  "finding",
  "sender",
  "unsubscribe_link",
] as const;
export type Variable = (typeof VARIABLES)[number];

const pattern = () => /\{\{([^{}]*)\}\}/g;
const known = new Set<string>(VARIABLES);

/** Variable names used in the texts, in order of first use, trimmed. */
export function usedVariables(...texts: string[]) {
  const seen: string[] = [];
  for (const t of texts)
    for (const m of t.matchAll(pattern())) {
      const name = m[1].trim();
      if (!seen.includes(name)) seen.push(name);
    }
  return seen;
}
export const unknownVariables = (...texts: string[]) =>
  usedVariables(...texts).filter((n) => !known.has(n));

export class VariableError extends Error {
  unknown: string[];
  constructor(unknown: string[]) {
    super(
      `Unknown variable ${unknown.map((u) => `{{${u}}}`).join(", ")}. Use ${VARIABLES.map((v) => `{{${v}}}`).join(", ")}.`,
    );
    this.unknown = unknown;
  }
}
export function assertKnown(...texts: string[]) {
  const bad = unknownVariables(...texts);
  if (bad.length) throw new VariableError(bad);
}

export function render(text: string, values: Partial<Record<Variable, string>>) {
  assertKnown(text);
  return text.replace(pattern(), (_, n: string) => {
    const v = values[n.trim() as Variable];
    if (v === undefined) throw Error(`No value for {{${n.trim()}}}`);
    return v;
  });
}

export const SAMPLE: Record<Variable, string> = {
  contact: "Alex",
  business: "Harbour Dental",
  city: "Leeds",
  industry: "Dental",
  pitch_link: "https://studio.example/p/0000000000000000",
  finding:
    "While reviewing your website, I noted the following. The booking button is hard to find on mobile.",
  sender: "Your name",
  unsubscribe_link: "https://studio.example/u/0000000000000000",
};

export type RenderContext = {
  origin: string;
  sender: string;
  now?: number;
  /** returns the lead's unsubscribe URL, created on first use */
  unsubscribe: (leadId: string) => string;
};

export const activeShare = (l: Lead, now = Date.now()) =>
  l.share && !l.blocked && l.share.expires > now ? l.share : undefined;

/** Values for one lead. Only variables the texts use are resolved, so a missing pitch only matters when {{pitch_link}} is used. */
export function leadValues(l: Lead, used: string[], c: RenderContext) {
  const p = l.profile;
  const v: Partial<Record<Variable, string>> = {
    contact: p.contact || p.name + " team",
    business: p.name,
    city: p.city,
    industry: p.industry,
    sender: c.sender,
  };
  if (used.includes("pitch_link")) {
    const s = activeShare(l, c.now);
    if (!s) throw Error("Publish a current pitch first");
    v.pitch_link = c.origin + "/p/" + s.token;
  }
  if (used.includes("finding")) {
    const topic = p.services.split(/,|\n/)[0] || p.industry || "your services";
    const f = (l.share?.audit ?? l.audit)?.findings[0];
    const line = pitchLine(l.enrichment);
    v.finding = f
      ? "While reviewing your website, I noted the following. " + f
      : line
        ? line
        : p.state === "Missing" || p.state === "Social only"
        ? "I couldn't find a dedicated website for " + p.name + "."
        : "I sketched a different way to present " +
          topic +
          (p.city ? " in " + p.city : "") +
          ".";
  }
  if (used.includes("unsubscribe_link")) v.unsubscribe_link = c.unsubscribe(l.id);
  return v;
}

/** Validates and renders texts for a lead; throws on unknown variables or missing data. */
export function renderForLead(texts: string[], l: Lead, c: RenderContext) {
  assertKnown(...texts);
  const values = leadValues(l, usedVariables(...texts), c);
  return texts.map((t) => render(t, values));
}
