import { websiteCopy, type Provider } from "./ai";
import { catalog } from "../../registry/catalog";
import { type Demo, type Lead, type Profile, log } from "./model";
export const references = catalog
  .filter((t) => t.status !== "retired")
  .map((t) => ({
    id: t.id,
    name: t.name,
    niche: t.niche,
    industry: t.industry,
    styles: t.styles,
    colors: Object.values(t.tokens.colors),
    status: t.status,
  }));
export function ranked(p: Profile) {
  const terms = (p.industry + " " + p.services).toLowerCase();
  const rank = (r: (typeof references)[number]) => {
    const match = [r.niche, r.industry, ...r.styles].filter((k) =>
      terms.includes(k.replaceAll("-", " ")),
    ).length;
    const suggested = /construction|roof|hvac|plumb|electric|tech|repair/.test(
      terms,
    )
      ? "ELE-001"
      : /fitness|gym|sport|creative/.test(terms)
        ? "DMA-002"
        : /restaurant|coffee|food|bak/.test(terms)
          ? "COF-001"
          : "DMA-001";
    return match * 10 + Number(r.id === suggested) * 5;
  };
  return [...references].sort((a, b) => rank(b) - rank(a));
}
export async function generate(
  l: Lead,
  id = "",
  style = "Auto",
  engine: Provider = "local",
) {
  const p = l.profile;
  const ref = id ? references.find((t) => t.id === id) : ranked(p)[0];
  if (!ref) throw Error("Select an available reference");
  const services = p.services
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const topic = (services[0] || p.industry || p.name).slice(0, 76);
  const where = p.city ? " in " + p.city.slice(0, 60) : "";
  const cta = /dent|salon|clinic|health|spa|fitness/i.test(p.industry)
    ? "Request an appointment"
    : /roof|construct|plumb|repair/i.test(p.industry)
      ? "Get an estimate"
      : "Start an enquiry";
  const direction =
    style !== "Auto"
      ? style
      : ["ELE-001", "DMA-002"].includes(ref.id)
        ? "Bold"
        : ["DMA-001", "COF-001"].includes(ref.id)
          ? "Editorial"
          : "Minimal";
  let content = {
    headline: topic + where,
    intro: (
      p.about ||
      "Explore " +
        (services.slice(0, 3).join(", ") || "the options") +
        " with " +
        p.name +
        ". Tell us what you need and how to reach you."
    ).slice(0, 600),
    cta,
  };
  if (engine !== "local") content = await websiteCopy(engine, p, direction);
  const demo: Demo = {
    ...content,
    art: l.art || "",
    style: direction,
    reference: ref.id,
    accent:
      ref.colors.find((c) => !/^#(f|e|0|1|2)/i.test(c)) ||
      ref.colors.at(-1) ||
      "#225d50",
  };
  l.demo = demo;
  if (["New", "Qualified"].includes(l.stage)) l.stage = "Demo ready";
  log(l, engine + " draft · " + ref.id + " / " + direction);
}
