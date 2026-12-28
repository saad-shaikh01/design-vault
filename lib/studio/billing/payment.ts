import { getBillingSettings } from "./settings";

/**
 * Payment links sit behind this interface so a real provider can be plugged in later. Studio itself never
 * takes or stores card data and never calls a payment processor: the default is the manual path, where the
 * owner pastes a link (or bank details) and marks the invoice paid by hand.
 */
export type PaymentLinkRequest = { invoiceNumber: string; amountMinor: number; currency: string; description: string };
export interface PaymentLinkProvider {
  readonly name: string;
  createLink(r: PaymentLinkRequest): Promise<{ url: string }>;
}
/** Uses the owner's default payment link from settings, if any. */
export const manualProvider: PaymentLinkProvider = {
  name: "manual",
  async createLink() {
    const url = getBillingSettings().paymentLink;
    if (!url) throw Error("Paste a payment link on the invoice or set a default one in Billing settings");
    return { url };
  },
};
/** Deterministic stand-in for tests: no network, no money. */
export class FakePaymentProvider implements PaymentLinkProvider {
  readonly name = "fake";
  calls: PaymentLinkRequest[] = [];
  async createLink(r: PaymentLinkRequest) {
    this.calls.push(r);
    return { url: `https://pay.example.test/${encodeURIComponent(r.invoiceNumber)}` };
  }
}
let current: PaymentLinkProvider = manualProvider;
export const paymentProvider = () => current;
export const setPaymentProvider = (p?: PaymentLinkProvider) => void (current = p ?? manualProvider);
