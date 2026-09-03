import { describe, expect, it } from "vitest";
import {
  abs,
  add,
  compare,
  divide,
  isNegative,
  isZero,
  money,
  multiply,
  negate,
  percentOf,
  subtract,
  sum,
  toDecimalString,
  toNumber,
  zero,
} from "../Money";
import { convert, type FxRates } from "../fx";

describe("construction", () => {
  it("holds a decimal string exactly", () => {
    expect(toDecimalString(money("1996075.25"))).toBe("1996075.2500");
  });

  it("pads and truncates to four places, rounding half up", () => {
    expect(toDecimalString(money("1.00005"))).toBe("1.0001");
    expect(toDecimalString(money("1.00004"))).toBe("1.0000");
  });

  it("keeps negatives negative", () => {
    expect(isNegative(money("-1"))).toBe(true);
    expect(toDecimalString(money("-0.5"))).toBe("-0.5000");
  });

  it("rejects nonsense", () => {
    expect(() => money("abc")).toThrow(TypeError);
    expect(() => money("")).toThrow(TypeError);
    expect(() => money(Number.NaN)).toThrow(TypeError);
  });

  it("distinguishes zero from empty", () => {
    expect(isZero(zero())).toBe(true);
    expect(toDecimalString(zero())).toBe("0.0000");
  });
});

describe("arithmetic", () => {
  it("adds without float drift", () => {
    // 0.1 + 0.2 === 0.30000000000000004 as floats.
    expect(toDecimalString(add(money("0.1"), money("0.2")))).toBe("0.3000");
  });

  it("sums a column exactly", () => {
    const cents = Array.from({ length: 10 }, () => money("0.1"));
    expect(toDecimalString(sum(cents))).toBe("1.0000");
  });

  it("subtracts and negates", () => {
    expect(toDecimalString(subtract(money("100"), money("250")))).toBe("-150.0000");
    expect(toDecimalString(negate(money("42")))).toBe("-42.0000");
    expect(toDecimalString(abs(money("-42")))).toBe("42.0000");
  });

  it("multiplies by a rate", () => {
    expect(toDecimalString(multiply(money("100", "USD"), 88.42))).toBe("8842.0000");
  });

  it("divides with rounding, not truncation", () => {
    expect(toDecimalString(divide(money("10"), 3))).toBe("3.3333");
  });

  it("refuses to divide by zero", () => {
    expect(() => divide(money("10"), 0)).toThrow(RangeError);
  });

  it("refuses to mix currencies", () => {
    expect(() => add(money("1", "INR"), money("1", "USD"))).toThrow(TypeError);
  });

  it("sums an empty column to zero, not NaN", () => {
    expect(isZero(sum([]))).toBe(true);
  });
});

describe("comparison", () => {
  it("orders a money column", () => {
    const rows = [money("300"), money("-50"), money("1200")];
    expect(rows.slice().sort(compare).map(toNumber)).toEqual([-50, 300, 1200]);
  });
});

describe("ratios", () => {
  it("computes a weight", () => {
    expect(percentOf(money("25"), money("200"))).toBeCloseTo(12.5, 10);
  });

  it("returns 0 rather than Infinity against a zero denominator", () => {
    expect(percentOf(money("25"), zero())).toBe(0);
  });
});

describe("fx", () => {
  const rates: FxRates = {
    INR: { currency: "INR", inrPerUnit: 1, asOf: "2025-08-29T00:00:00Z" },
    USD: { currency: "USD", inrPerUnit: 88.42, asOf: "2025-08-29T00:00:00Z" },
    AED: { currency: "AED", inrPerUnit: 24.07, asOf: "2025-08-29T00:00:00Z" },
  };

  it("converts USD to INR at the dated rate", () => {
    const converted = convert(money("196.40", "USD"), "INR", rates);
    expect(converted.currency).toBe("INR");
    expect(toNumber(converted)).toBeCloseTo(17365.69, 2);
  });

  it("passes INR through untouched", () => {
    const inr = money("500");
    expect(convert(inr, "INR", rates)).toBe(inr);
  });
});
