import { z } from "zod";
import { db } from "../store";
import { isCurrency } from "./money";

const text = (max: number) => z.string().trim().max(max).default("");
const url = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || /^https?:\/\/[^\s<>"']+$/i.test(v), "Use a full https:// link")
  .default("");

/**
 * Owner-configured billing settings. Nothing here is a default legal or tax claim: tax rate, legal text and
 * contract wording start empty and are written by the owner. Studio never processes cards.
 */
export const billingSettings = z.object({
  currency: z.string().trim().toUpperCase().refine(isCurrency, "Unsupported currency").default("USD"),
  businessName: text(120),
  businessAddress: text(400),
  businessEmail: text(160),
  taxLabel: text(40),
  /** Basis points (1% = 100). 0 until the owner sets it. */
  taxBps: z.coerce.number().int().min(0).max(10_000).default(0),
  taxInclusive: z.boolean().default(false),
  taxId: text(60),
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,12}$/, "Prefix: up to 12 letters, digits or dashes")
    .default("INV"),
  creditPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,12}$/, "Prefix: up to 12 letters, digits or dashes")
    .default("CN"),
  proposalValidDays: z.coerce.number().int().min(1).max(180).default(14),
  invoiceDueDays: z.coerce.number().int().min(0).max(120).default(7),
  /** Share of a one-off proposal total billed up front, in basis points. */
  depositBps: z.coerce.number().int().min(0).max(10_000).default(5000),
  /** Shown on every proposal. Written by the owner; Studio ships no legal text. */
  termsText: text(4000),
  contractText: text(6000),
  /** Where clients pay: bank details, wallet number, Payoneer or Stripe link. Free text and a default link. */
  paymentInstructions: text(1500),
  paymentLink: url,
  /** Public invoice link lifetime in days, counted from issue. */
  invoiceLinkDays: z.coerce.number().int().min(1).max(730).default(90),
});
export type BillingSettings = z.output<typeof billingSettings>;

const KEY = "billing";
export function getBillingSettings(): BillingSettings {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name=?").get(KEY) as { value: string } | undefined;
  let stored: unknown = {};
  try {
    stored = row ? JSON.parse(row.value) : {};
  } catch {
    stored = {};
  }
  return billingSettings.parse(stored);
}
export function saveBillingSettings(input: unknown) {
  const next = billingSettings.parse({ ...getBillingSettings(), ...(input as object) });
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(KEY, JSON.stringify(next));
  return next;
}
