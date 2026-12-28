import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, save, transaction } from "../store";
import { log, stages, type Lead } from "../model";
import { MAX_MINOR, formatMoney, isCurrency, totals, type Discount } from "./money";
import { getBillingSettings } from "./settings";
import { getPackage } from "./packages";
import { billingEvent } from "./events";
import { createInvoicesFromProposal } from "./invoices";
import { lineInput, type Party, type ProposalLine } from "./lines";
export type { Party, ProposalLine };
export { lineInput };
import { createRecurring } from "./recurring";

export type ProposalStatus = "draft" | "sent" | "viewed" | "accepted" | "declined" | "expired" | "revoked";
export const proposalStatuses: ProposalStatus[] = ["draft", "sent", "viewed", "accepted", "declined", "expired", "revoked"];
/** Allowed status changes. accepted, declined, expired and revoked are final: to try again, duplicate the proposal. */
export const transitions: Record<ProposalStatus, ProposalStatus[]> = {
  draft: ["sent"],
  sent: ["viewed", "accepted", "declined", "expired", "revoked"],
  viewed: ["accepted", "declined", "expired", "revoked"],
  accepted: [],
  declined: [],
  expired: [],
  revoked: [],
};
export const canTransition = (from: ProposalStatus, to: ProposalStatus) => transitions[from].includes(to);

const milestone = z.object({ label: z.string().trim().min(1).max(60), bps: z.number().int().min(1).max(10_000) });
export type Milestone = z.output<typeof milestone>;
const discountInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("percent"), value: z.number().int().min(0).max(10_000) }),
  z.object({ kind: z.literal("fixed"), value: z.number().int().min(0).max(MAX_MINOR) }),
]);
export const proposalInput = z.object({
  title: z.string().trim().max(160).default(""),
  currency: z.string().trim().toUpperCase().refine(isCurrency, "Unsupported currency"),
  lines: z.array(lineInput).min(1, "Add at least one line").max(40),
  discount: discountInput.default({ kind: "none" }),
  tax_bps: z.number().int().min(0).max(10_000),
  tax_label: z.string().trim().max(40).default(""),
  tax_inclusive: z.boolean().default(false),
  scope: z.string().trim().max(1600).default(""),
  timeline: z.string().trim().max(100).default(""),
  terms: z.string().trim().max(4000).default(""),
  contract_text: z.string().trim().max(6000).default(""),
  milestones: z.array(milestone).min(1).max(6),
  valid_days: z.number().int().min(1).max(180),
});

export type Proposal = {
  id: string;
  lead_id: string;
  token: string;
  status: ProposalStatus;
  currency: string;
  title: string;
  lines: ProposalLine[];
  discount: { kind: "none" | "percent" | "fixed"; value: number };
  tax_bps: number;
  tax_label: string;
  tax_inclusive: boolean;
  subtotal_minor: number;
  discount_minor: number;
  tax_minor: number;
  total_minor: number;
  monthly_minor: number;
  scope: string;
  timeline: string;
  terms: string;
  contract_text: string;
  milestones: Milestone[];
  valid_days: number;
  valid_until: string | null;
  seller: Party;
  client: Party;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  viewed_at: string | null;
  accepted_at: string | null;
  accepted_name: string | null;
  accepted_ip: string | null;
  accepted_via: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  revoked_at: string | null;
};

type Row = Record<string, unknown>;
const parse = <T>(s: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(s)) as T;
  } catch {
    return fallback;
  }
};
function out(r: Row): Proposal {
  return {
    ...(r as unknown as Proposal),
    lines: parse(r.lines, []),
    milestones: parse(r.milestones, []),
    seller: parse(r.seller, { name: "" }),
    client: parse(r.client, { name: "" }),
    tax_inclusive: !!r.tax_inclusive,
    discount: { kind: r.discount_kind as "none", value: Number(r.discount_value) },
  };
}
const newToken = () => randomBytes(24).toString("hex");
export const validToken = (t: string) => /^[a-f0-9]{48}$/.test(t);

/** Moves sent/viewed proposals past their validity date to `expired`. Cheap; called before reads. */
export function expireDue(now = new Date()) {
  const rows = db()
    .prepare("SELECT id FROM proposals WHERE status IN ('sent','viewed') AND valid_until IS NOT NULL AND valid_until<=?")
    .all(now.toISOString()) as { id: string }[];
  for (const { id } of rows) {
    db().prepare("UPDATE proposals SET status='expired',updated_at=? WHERE id=?").run(now.toISOString(), id);
    billingEvent("proposal", id, "expired", "", now);
  }
  return rows.length;
}
export function getProposal(id: string, now = new Date()): Proposal {
  expireDue(now);
  const r = db().prepare("SELECT * FROM proposals WHERE id=?").get(id) as Row | undefined;
  if (!r) throw Error("Proposal not found");
  return out(r);
}
export function proposalByToken(token: string, now = new Date()): Proposal | undefined {
  if (!validToken(token)) return undefined;
  expireDue(now);
  const r = db().prepare("SELECT * FROM proposals WHERE token=?").get(token) as Row | undefined;
  return r ? out(r) : undefined;
}
export function listProposals(opts: { leadId?: string; status?: string } = {}, now = new Date()) {
  expireDue(now);
  const where: string[] = [];
  const args: string[] = [];
  if (opts.leadId) {
    where.push("lead_id=?");
    args.push(opts.leadId);
  }
  if (opts.status) {
    where.push("status=?");
    args.push(opts.status);
  }
  const rows = db()
    .prepare(`SELECT * FROM proposals ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT 500`)
    .all(...args) as Row[];
  return rows.map(out);
}

function compute(p: z.output<typeof proposalInput>) {
  const once = p.lines.filter((l) => !l.interval);
  const monthly = p.lines.filter((l) => l.interval === "month");
  const discount: Discount =
    p.discount.kind === "none" ? { kind: "none" } : p.discount.kind === "percent" ? { kind: "percent", bps: p.discount.value } : { kind: "fixed", minor: p.discount.value };
  const t = totals(once, discount, p.tax_bps, p.tax_inclusive);
  const m = totals(monthly, { kind: "none" }, p.tax_bps, p.tax_inclusive);
  if (once.length && t.total <= 0) throw Error("The proposal total must be above zero");
  return { ...t, monthly: m.total };
}
function checkMilestones(ms: Milestone[]) {
  if (ms.reduce((a, m) => a + m.bps, 0) !== 10_000) throw Error("Payment milestones must add up to 100%");
}
const defaultMilestones = (depositBps: number): Milestone[] =>
  depositBps > 0 && depositBps < 10_000
    ? [
        { label: "Deposit", bps: depositBps },
        { label: "Final payment", bps: 10_000 - depositBps },
      ]
    : [{ label: "Full payment", bps: 10_000 }];

function party(l: Lead) {
  return { name: l.profile.name, contact: l.profile.contact || "", email: l.profile.email || "" } satisfies Party;
}
function sellerParty(): Party {
  const s = getBillingSettings();
  return { name: s.businessName, address: s.businessAddress, email: s.businessEmail, taxId: s.taxId };
}

/** New draft proposal for a lead, prefilled from packages and the owner's billing settings. */
export function createProposal(input: { leadId: string; packageIds?: string[]; title?: string }, now = new Date()): Proposal {
  const lead = get(input.leadId);
  const s = getBillingSettings();
  const pkgs = (input.packageIds ?? []).map(getPackage);
  for (const p of pkgs) if (!p.active) throw Error(`“${p.name}” is retired`);
  const currency = pkgs[0]?.currency ?? s.currency;
  if (pkgs.some((p) => p.currency !== currency)) throw Error("All packages in one proposal must use the same currency");
  const lines: ProposalLine[] = pkgs.map((p) => ({
    id: randomUUID(),
    kind: p.kind,
    package_id: p.id,
    description: p.name,
    qty: 1,
    unit_minor: p.price_minor,
    interval: p.interval,
  }));
  const main = pkgs.find((p) => p.kind === "package");
  const id = randomUUID();
  const iso = now.toISOString();
  const draft = {
    title: (input.title ?? "").trim() || `Website proposal for ${lead.profile.name}`,
    currency,
    lines,
    discount: { kind: "none" as const },
    tax_bps: s.taxBps,
    tax_label: s.taxLabel,
    tax_inclusive: s.taxInclusive,
    scope: pkgs
      .map((p) => p.scope || p.summary)
      .filter(Boolean)
      .join("\n\n"),
    timeline: main?.timeline ?? "",
    terms: s.termsText,
    contract_text: s.contractText,
    milestones: defaultMilestones(s.depositBps),
    valid_days: s.proposalValidDays,
  };
  const t = lines.length ? totalsSafe(draft) : { subtotal: 0, discount: 0, tax: 0, total: 0, monthly: 0 };
  db()
    .prepare(
      `INSERT INTO proposals(id,lead_id,token,status,currency,lines,discount_kind,discount_value,tax_bps,tax_label,tax_inclusive,
 subtotal_minor,discount_minor,tax_minor,total_minor,monthly_minor,title,scope,timeline,terms,contract_text,milestones,valid_days,
 seller,client,created_at,updated_at) VALUES(?,?,?,'draft',?,?,'none',0,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id, lead.id, newToken(), currency, JSON.stringify(lines), draft.tax_bps, draft.tax_label, +draft.tax_inclusive,
      t.subtotal, t.discount, t.tax, t.total, t.monthly, draft.title, draft.scope, draft.timeline, draft.terms, draft.contract_text,
      JSON.stringify(draft.milestones), draft.valid_days, JSON.stringify(sellerParty()), JSON.stringify(party(lead)), iso, iso,
    );
  billingEvent("proposal", id, "created", lead.profile.name, now);
  return getProposal(id, now);
}
function totalsSafe(p: { currency: string; lines: ProposalLine[]; discount: { kind: "none" }; tax_bps: number; tax_inclusive: boolean }) {
  const once = p.lines.filter((l) => !l.interval);
  const monthly = p.lines.filter((l) => l.interval === "month");
  const t = totals(once, { kind: "none" }, p.tax_bps, p.tax_inclusive);
  return { ...t, monthly: totals(monthly, { kind: "none" }, p.tax_bps, p.tax_inclusive).total };
}

/** Edits a draft. Anything else is frozen by a database trigger as well. */
export function saveProposal(id: string, input: unknown, now = new Date()): Proposal {
  const cur = getProposal(id, now);
  if (cur.status !== "draft") throw Error("Only a draft can be edited. Duplicate it to make changes.");
  const p = proposalInput.parse(input);
  checkMilestones(p.milestones);
  const lines = p.lines.map((l) => ({ ...l, id: l.id ?? randomUUID() }));
  const t = compute({ ...p, lines });
  db()
    .prepare(
      `UPDATE proposals SET title=?,currency=?,lines=?,discount_kind=?,discount_value=?,tax_bps=?,tax_label=?,tax_inclusive=?,
 subtotal_minor=?,discount_minor=?,tax_minor=?,total_minor=?,monthly_minor=?,scope=?,timeline=?,terms=?,contract_text=?,milestones=?,
 valid_days=?,updated_at=? WHERE id=?`,
    )
    .run(
      p.title, p.currency, JSON.stringify(lines), p.discount.kind, p.discount.kind === "none" ? 0 : p.discount.value, p.tax_bps, p.tax_label,
      +p.tax_inclusive, t.subtotal, t.discount, t.tax, t.total, t.monthly, p.scope, p.timeline, p.terms, p.contract_text,
      JSON.stringify(p.milestones), p.valid_days, now.toISOString(), id,
    );
  return getProposal(id, now);
}

function setStatus(p: Proposal, to: ProposalStatus, sets: string, args: unknown[], now: Date, detail = "") {
  if (!canTransition(p.status, to)) throw Error(`A ${p.status} proposal cannot become ${to}`);
  db()
    .prepare(`UPDATE proposals SET status=?,updated_at=?${sets ? "," + sets : ""} WHERE id=? AND status=?`)
    .run(to, now.toISOString(), ...(args as never[]), p.id, p.status);
  billingEvent("proposal", p.id, to, detail, now);
}

/** Pushes the lead to the Proposal stage when it is earlier in the pipeline and records an event. Retries once on a stale revision. */
function touchLead(leadId: string, change: (l: Lead) => void) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const l = get(leadId);
      change(l);
      save(l);
      return;
    } catch (e) {
      if (attempt || !(e instanceof Error) || !/Changed by another/.test(e.message)) throw e;
    }
  }
}
const stageIndex = (s: Lead["stage"]) => stages.indexOf(s);

export function sendProposal(id: string, now = new Date()): Proposal {
  return transaction(() => {
    const p = getProposal(id, now);
    if (p.status !== "draft") throw Error("This proposal was already sent");
    const lead = get(p.lead_id);
    if (lead.blocked) throw Error("This lead is marked do not contact");
    if (!p.lines.length || p.total_minor + p.monthly_minor <= 0) throw Error("Add priced lines before sending");
    const until = new Date(now.getTime() + p.valid_days * 86_400_000).toISOString();
    setStatus(p, "sent", "sent_at=?,valid_until=?", [now.toISOString(), until], now);
    touchLead(p.lead_id, (l) => {
      if (stageIndex(l.stage) < stageIndex("Proposal") && l.stage !== "Lost") l.stage = "Proposal";
      log(l, `Proposal sent · ${p.title}`);
    });
    return getProposal(id, now);
  });
}
/** First view by the client. Later views change nothing. */
export function markViewed(id: string, now = new Date()) {
  const p = getProposal(id, now);
  if (p.status === "sent") setStatus(p, "viewed", "viewed_at=?", [now.toISOString()], now);
}
export function revokeProposal(id: string, now = new Date()): Proposal {
  const p = getProposal(id, now);
  setStatus(p, "revoked", "revoked_at=?", [now.toISOString()], now);
  return getProposal(id, now);
}

const nameField = z.string().trim().min(2, "Enter your full name").max(100);
/**
 * Acceptance. `via` "client_link" comes from the public page (checkbox, name, timestamp, IP);
 * "owner" is the owner recording an offline acceptance. This is NOT a legal e-signature.
 */
export function acceptProposal(
  id: string,
  a: { name: string; agreed: boolean; ip?: string; via: "client_link" | "owner" },
  now = new Date(),
): Proposal {
  return transaction(() => {
    const p = getProposal(id, now);
    if (!a.agreed) throw Error("Tick the box to confirm you accept");
    const name = nameField.parse(a.name);
    setStatus(p, "accepted", "accepted_at=?,accepted_name=?,accepted_ip=?,accepted_via=?", [now.toISOString(), name, (a.ip ?? "").slice(0, 64), a.via], now, `${name} via ${a.via}`);
    touchLead(p.lead_id, (l) => {
      if (l.stage !== "Delivered") l.stage = "Won";
      l.follow = "";
      log(l, `Proposal accepted by ${name} · ${formatMoney(p.total_minor, p.currency)} · ${p.title}`);
    });
    createInvoicesFromProposal(id, now);
    for (const m of p.lines.filter((l) => l.interval === "month"))
      createRecurring({ leadId: p.lead_id, proposalId: p.id, description: m.description, amountMinor: m.unit_minor * m.qty, currency: p.currency, from: now });
    return getProposal(id, now);
  });
}
export function declineProposal(id: string, reason: string, now = new Date()): Proposal {
  const p = getProposal(id, now);
  const r = z.string().trim().max(500).parse(reason);
  setStatus(p, "declined", "declined_at=?,decline_reason=?", [now.toISOString(), r], now, r);
  touchLead(p.lead_id, (l) => log(l, `Proposal declined${r ? ` · ${r}` : ""}`));
  return getProposal(id, now);
}
/** A new draft with the same lines, for revising a sent, expired or declined proposal. */
export function duplicateProposal(id: string, now = new Date()): Proposal {
  const p = getProposal(id, now);
  const d = createProposal({ leadId: p.lead_id, title: p.title }, now);
  const saved = saveProposal(
    d.id,
    {
      title: p.title,
      currency: p.currency,
      lines: p.lines.map((l) => ({ ...l, id: undefined })),
      discount: p.discount.kind === "none" ? { kind: "none" } : p.discount,
      tax_bps: p.tax_bps,
      tax_label: p.tax_label,
      tax_inclusive: p.tax_inclusive,
      scope: p.scope,
      timeline: p.timeline,
      terms: p.terms,
      contract_text: p.contract_text,
      milestones: p.milestones,
      valid_days: p.valid_days,
    },
    now,
  );
  billingEvent("proposal", saved.id, "duplicated", `from ${p.id}`, now);
  return saved;
}
export function deleteProposal(id: string, now = new Date()) {
  const p = getProposal(id, now);
  if (p.status !== "draft") throw Error("Only drafts can be deleted. Revoke a sent proposal instead.");
  db().prepare("DELETE FROM proposals WHERE id=?").run(id);
}
