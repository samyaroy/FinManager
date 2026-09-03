import { describe, expect, it } from "vitest";
import { money, zero } from "../Money";
import {
  EMPTY_MARK,
  formatDate,
  formatMoney,
  formatPP,
  formatPercent,
  formatSignedPercent,
} from "../format";
import { formatQuantity, quantity } from "../Quantity";

describe("Indian grouping", () => {
  // The three shapes named in DESIGN.md §8.1.
  it("groups in lakh/crore", () => {
    expect(formatMoney(money("1996075"))).toBe("₹19,96,075");
  });

  it("compacts to lakh", () => {
    expect(formatMoney(money("1996075"), { compact: true })).toBe("₹19.96L");
  });

  it("compacts to crore, trimming the trailing zero", () => {
    expect(formatMoney(money("12000000"), { compact: true })).toBe("₹1.2Cr");
  });

  it("holds full grouping below a lakh", () => {
    expect(formatMoney(money("99999"), { compact: true })).toBe("₹99,999");
    expect(formatMoney(money("45230"))).toBe("₹45,230");
  });

  it("rounds paise to the rupee rather than truncating", () => {
    expect(formatMoney(money("99.6"))).toBe("₹100");
    expect(formatMoney(money("99.4"))).toBe("₹99");
  });
});

describe("signs", () => {
  it("uses a true minus sign, not a hyphen", () => {
    expect(formatMoney(money("-4500"))).toBe("−₹4,500");
  });

  it("adds an explicit plus only when asked", () => {
    expect(formatMoney(money("4500"))).toBe("₹4,500");
    expect(formatMoney(money("4500"), { signed: true })).toBe("+₹4,500");
  });
});

describe("foreign currencies", () => {
  it("shows two decimals and the native symbol", () => {
    expect(formatMoney(money("196.4", "USD"))).toBe("$196.40");
    expect(formatMoney(money("88.5", "AED"))).toBe("dh88.50");
  });

  it("compacts foreign amounts with K/M, not lakh", () => {
    expect(formatMoney(money("2500000", "USD"), { compact: true })).toBe("$2.5M");
  });
});

describe("zero versus empty", () => {
  it("renders a genuine zero as ₹0", () => {
    expect(formatMoney(zero())).toBe("₹0");
  });

  it("renders a missing date as the empty mark", () => {
    expect(formatDate(null)).toBe(EMPTY_MARK);
    expect(formatDate("not-a-date")).toBe(EMPTY_MARK);
  });
});

describe("percentages", () => {
  it("formats plain, signed and percentage-point values", () => {
    expect(formatPercent(12.34)).toBe("12.3%");
    expect(formatSignedPercent(-4.2)).toBe("−4.2%");
    expect(formatPP(1.55)).toBe("+1.6pp");
    expect(formatPercent(Number.NaN)).toBe(EMPTY_MARK);
  });
});

describe("quantities", () => {
  it("drops trailing zeros for whole share counts", () => {
    expect(formatQuantity(quantity("12"))).toBe("12");
  });

  it("keeps eight places for crypto", () => {
    expect(formatQuantity(quantity("0.00412345"))).toBe("0.00412345");
  });

  it("groups large quantities in the Indian style", () => {
    expect(formatQuantity(quantity("125000"))).toBe("1,25,000");
  });
});
