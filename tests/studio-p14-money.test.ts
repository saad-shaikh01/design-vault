import { describe, expect, test } from "vitest";
import { addMonths, allocate, bps, divRound, formatMoney, parseMoney, parsePercent, percentText, toDecimal, totals } from "../lib/studio/billing/money";

describe("money parsing and formatting", () => {
  test("parses to integer minor units without float error", () => {
    expect(parseMoney("1250.50", "USD")).toBe(125050);
    expect(parseMoney("$1,250.5", "USD")).toBe(125050);
    expect(parseMoney("0.07", "USD")).toBe(7);
    expect(parseMoney("19.99", "USD")).toBe(1999); // 19.99*100 is 1998.9999999999998 in floats
    expect(parseMoney("1000", "JPY")).toBe(1000);
    expect(parseMoney("1.234", "KWD")).toBe(1234);
  });
  test("rejects ambiguous or invalid input", () => {
    for (const bad of ["", "abc", "-5", "1.234", "1,25", "1..2", "12 34.5.6"]) expect(() => parseMoney(bad, "USD"), bad).toThrow();
    expect(() => parseMoney("10.5", "JPY")).toThrow(/0 decimal/);
    expect(() => parseMoney("1", "XXX")).toThrow(/Unsupported/);
    expect(() => parseMoney("999999999999", "USD")).toThrow(/too large/);
  });
  test("formats per currency", () => {
    expect(formatMoney(125050, "USD")).toBe("$1,250.50");
    expect(formatMoney(5, "USD")).toBe("$0.05");
    expect(formatMoney(-1999, "USD")).toBe("-$19.99");
    expect(formatMoney(100000000, "PKR")).toBe("Rs 1,000,000.00");
    expect(formatMoney(1250, "JPY")).toBe("¥1,250");
    expect(formatMoney(1234, "KWD")).toBe("KWD 1.234");
    expect(formatMoney(99, "EUR")).toBe("€0.99");
    expect(toDecimal(125050, "USD")).toBe("1250.50");
    expect(toDecimal(7, "USD")).toBe("0.07");
    expect(toDecimal(1500, "JPY")).toBe("1500");
  });
  test("percent helpers", () => {
    expect(parsePercent("12.5")).toBe(1250);
    expect(parsePercent("5%")).toBe(500);
    expect(parsePercent("100")).toBe(10000);
    expect(() => parsePercent("100.01")).toThrow();
    expect(() => parsePercent("1.234")).toThrow();
    expect(percentText(1250)).toBe("12.5%");
    expect(percentText(500)).toBe("5%");
    expect(percentText(1275)).toBe("12.75%");
  });
});

describe("rounding", () => {
  test("half away from zero on integers", () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(4, 2)).toBe(2);
    expect(divRound(-5, 2)).toBe(-3);
    expect(divRound(1, 3)).toBe(0);
    expect(divRound(2, 3)).toBe(1);
    expect(bps(1999, 825)).toBe(165); // 164.9175 -> 165
    expect(bps(10, 5000)).toBe(5);
    expect(bps(1, 5000)).toBe(1); // 0.5 -> 1
  });
  test("allocate always sums to the total and is deterministic", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1, [1, 1])).toEqual([1, 0]);
    expect(allocate(0, [50, 50])).toEqual([0, 0]);
    for (const total of [1, 7, 999, 100001, 33333337]) for (const w of [[5000, 5000], [3000, 3000, 4000], [1, 2, 3, 4, 5]]) {
      const parts = allocate(total, w);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      expect(parts.every((x) => x >= 0)).toBe(true);
    }
    expect(() => allocate(10, [])).toThrow();
    expect(() => allocate(10, [0, 0])).toThrow();
  });
  test("addMonths clamps to month end", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-03-31", 1)).toBe("2026-04-30");
    expect(addMonths("2026-04-30", 1)).toBe("2026-05-30");
  });
});

describe("totals, discount and tax", () => {
  const l = (unit: number, qty = 1) => ({ description: "x", qty, unit_minor: unit });
  test("no tax, no discount", () => {
    expect(totals([l(10000), l(2500, 2)], { kind: "none" }, 0, false)).toEqual({ subtotal: 15000, discount: 0, net: 15000, tax: 0, total: 15000 });
  });
  test("exclusive tax is added on the discounted amount", () => {
    // 1,000.00 less 10% = 900.00; 8.25% tax = 74.25
    const t = totals([l(100000)], { kind: "percent", bps: 1000 }, 825, false);
    expect(t).toEqual({ subtotal: 100000, discount: 10000, net: 90000, tax: 7425, total: 97425 });
  });
  test("inclusive tax is extracted, total unchanged", () => {
    // 1,200.00 inclusive of 20%: tax = 200.00
    const t = totals([l(120000)], { kind: "none" }, 2000, true);
    expect(t).toEqual({ subtotal: 120000, discount: 0, net: 100000, tax: 20000, total: 120000 });
    // odd amount: 0.99 inclusive of 8%: net = round(0.99/1.08)=0.92 -> tax 0.07
    const o = totals([l(99)], { kind: "none" }, 800, true);
    expect(o.net + o.tax).toBe(99);
    expect(o.tax).toBe(7);
  });
  test("tax is computed once, so splitting lines does not change the total", () => {
    const one = totals([l(3, 100)], { kind: "none" }, 1000, false);
    const many = totals(Array.from({ length: 100 }, () => l(3)), { kind: "none" }, 1000, false);
    expect(many).toEqual(one);
  });
  test("fixed discount and bounds", () => {
    expect(totals([l(5000)], { kind: "fixed", minor: 1234 }, 0, false).total).toBe(3766);
    expect(() => totals([l(5000)], { kind: "fixed", minor: 5001 }, 0, false)).toThrow(/larger/);
    expect(() => totals([l(5000)], { kind: "percent", bps: 10001 }, 0, false)).toThrow();
    expect(() => totals([l(5000)], { kind: "none" }, 10001, false)).toThrow();
    expect(() => totals([l(-1)], { kind: "none" }, 0, false)).toThrow();
    expect(() => totals([{ description: "x", qty: 1.5, unit_minor: 1 }], { kind: "none" }, 0, false)).toThrow();
    expect(totals([l(5000)], { kind: "percent", bps: 10000 }, 500, false).total).toBe(0);
  });
  test("invariants over many amounts: parts always add up", () => {
    for (let a = 1; a < 3000; a += 37) for (const rate of [0, 500, 825, 1250, 1500, 2000, 2300]) for (const inc of [false, true]) {
      const t = totals([l(a, 3)], { kind: "percent", bps: 1250 }, rate, inc);
      expect(t.subtotal - t.discount).toBe(inc ? t.total : t.net);
      expect(t.net + t.tax).toBe(t.total);
      expect(t.tax).toBeGreaterThanOrEqual(0);
    }
  });
});
