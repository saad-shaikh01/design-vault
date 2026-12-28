/**
 * Money is always an integer number of minor units (cents, paisa, yen). No floats are used for
 * amounts: percentages are basis points (1% = 100 bps) and rounding is "half away from zero" on integers.
 */
export const MAX_MINOR = 10_000_000_000; // 100M major units in a 2-decimal currency: a hard sanity cap

/** Currencies the studio offers. The exponent is the number of decimals of the minor unit. */
export const CURRENCIES: Record<string, { exponent: number; name: string }> = {
  USD: { exponent: 2, name: "US dollar" },
  EUR: { exponent: 2, name: "Euro" },
  GBP: { exponent: 2, name: "Pound sterling" },
  PKR: { exponent: 2, name: "Pakistani rupee" },
  INR: { exponent: 2, name: "Indian rupee" },
  AED: { exponent: 2, name: "UAE dirham" },
  SAR: { exponent: 2, name: "Saudi riyal" },
  CAD: { exponent: 2, name: "Canadian dollar" },
  AUD: { exponent: 2, name: "Australian dollar" },
  JPY: { exponent: 0, name: "Japanese yen" },
  KWD: { exponent: 3, name: "Kuwaiti dinar" },
};
export const isCurrency = (c: string) => Object.hasOwn(CURRENCIES, c);
export const exponent = (c: string) => {
  const e = CURRENCIES[c]?.exponent;
  if (e === undefined) throw Error(`Unsupported currency ${c}`);
  return e;
};

/** Integer division rounding half away from zero. */
export function divRound(n: number, d: number) {
  if (!Number.isInteger(n) || !Number.isInteger(d) || d <= 0) throw Error("Integer arithmetic only");
  const q = Math.floor(Math.abs(n) / d);
  const r = Math.abs(n) - q * d;
  const up = r * 2 >= d ? 1 : 0;
  return (n < 0 ? -1 : 1) * (q + up);
}
/** amount × basis points, rounded to the nearest minor unit (half away from zero). */
export const bps = (amount: number, rate: number) => divRound(amount * rate, 10_000);

/**
 * Parses what a person types ("1,250.50", "1250", "$ 99.9") into minor units. Rejects more decimals than the
 * currency has, negatives and anything that is not a plain number: it never guesses.
 */
export function parseMoney(input: string, currency: string): number {
  const e = exponent(currency);
  const s = input.trim().replace(/^[^\d.,-]+/, "").replace(/\s+/g, "");
  if (!/^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$/.test(s)) throw Error("Enter an amount such as 1250.50");
  const [whole, frac = ""] = s.replaceAll(",", "").split(".");
  if (frac.length > e) throw Error(`${currency} has ${e} decimal place${e === 1 ? "" : "s"}`);
  const minor = Number(whole + frac.padEnd(e, "0"));
  if (!Number.isSafeInteger(minor) || minor > MAX_MINOR) throw Error("Amount is too large");
  return minor;
}
/** Plain decimal text for an input field: 125050 USD -> "1250.50". */
export function toDecimal(minor: number, currency: string) {
  const e = exponent(currency);
  const sign = minor < 0 ? "-" : "";
  const a = String(Math.abs(minor)).padStart(e + 1, "0");
  return e ? `${sign}${a.slice(0, -e)}.${a.slice(-e)}` : sign + a;
}
/** Display text, e.g. "$1,250.50", "Rs 1,250.50" or "¥1,250". Uses integer digit grouping, never float maths. */
export function formatMoney(minor: number, currency: string, locale = "en-US") {
  const e = exponent(currency);
  const neg = minor < 0;
  const a = Math.abs(minor);
  const base = 10 ** e;
  const whole = Math.floor(a / base);
  const frac = String(a % base).padStart(e, "0");
  const grouped = new Intl.NumberFormat(locale, { useGrouping: true, maximumFractionDigits: 0 }).format(whole);
  const sym = SYMBOL[currency];
  const num = e ? `${grouped}.${frac}` : grouped;
  const text = sym ? (sym.length > 1 ? `${sym} ${num}` : sym + num) : `${currency} ${num}`;
  return neg ? "-" + text : text;
}
const SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", PKR: "Rs", INR: "₹", JPY: "¥", AED: "AED", SAR: "SAR", CAD: "CA$", AUD: "A$" };

/**
 * Splits `total` by integer weights with the largest-remainder method. The parts always add up to `total`
 * exactly; ties go to the earlier part, so the result is deterministic.
 */
export function allocate(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length || sum <= 0 || weights.some((w) => !Number.isInteger(w) || w < 0)) throw Error("Invalid weights");
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  const rest = total - parts.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, r: (total * w) % sum }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; k < rest; k++) parts[order[k].i]++;
  return parts;
}

export type Line = { description: string; qty: number; unit_minor: number };
export type Discount = { kind: "none" } | { kind: "percent"; bps: number } | { kind: "fixed"; minor: number };
export type Totals = { subtotal: number; discount: number; net: number; tax: number; total: number };

/**
 * Totals for a set of lines. Tax is computed once on the discounted amount (not per line) so the result does
 * not drift with the number of lines. Exclusive: tax is added. Inclusive: line prices already contain tax and
 * the tax part is extracted. Discount percent applies to the subtotal and never exceeds it.
 */
export function totals(lines: Line[], discount: Discount, taxBps: number, inclusive: boolean): Totals {
  let subtotal = 0;
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 10_000) throw Error("Quantity must be a whole number");
    if (!Number.isSafeInteger(l.unit_minor) || l.unit_minor < 0) throw Error("Prices cannot be negative");
    subtotal += l.qty * l.unit_minor;
  }
  if (subtotal > MAX_MINOR) throw Error("Amount is too large");
  if (!Number.isInteger(taxBps) || taxBps < 0 || taxBps > 10_000) throw Error("Tax rate must be between 0% and 100%");
  let d = 0;
  if (discount.kind === "percent") {
    if (!Number.isInteger(discount.bps) || discount.bps < 0 || discount.bps > 10_000) throw Error("Discount must be between 0% and 100%");
    d = bps(subtotal, discount.bps);
  } else if (discount.kind === "fixed") {
    if (!Number.isSafeInteger(discount.minor) || discount.minor < 0) throw Error("Discount cannot be negative");
    d = discount.minor;
  }
  if (d > subtotal) throw Error("Discount is larger than the subtotal");
  const after = subtotal - d;
  if (inclusive) {
    const tax = after - divRound(after * 10_000, 10_000 + taxBps);
    return { subtotal, discount: d, net: after - tax, tax, total: after };
  }
  const tax = bps(after, taxBps);
  return { subtotal, discount: d, net: after, tax, total: after + tax };
}
/** "12.5" -> 1250 bps. At most two decimals. */
export function parsePercent(input: string | number): number {
  const s = String(input).trim().replace(/%$/, "");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) throw Error("Enter a percentage such as 12.5");
  const [w, f = ""] = s.split(".");
  const v = Number(w) * 100 + Number(f.padEnd(2, "0"));
  if (v > 10_000) throw Error("A percentage cannot exceed 100");
  return v;
}
export const percentText = (b: number) => (b % 100 ? (b / 100).toFixed(2).replace(/0$/, "") : String(b / 100)) + "%";
/** Adds calendar months to a YYYY-MM-DD date, clamping to the end of a shorter month (31 Jan + 1 = 28/29 Feb). */
export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${String(ny).padStart(4, "0")}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
