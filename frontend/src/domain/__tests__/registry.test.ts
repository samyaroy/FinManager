import { describe, expect, it } from "vitest";
import {
  CATEGORY_KEYS,
  REGISTRY,
  categoriesInGroup,
  getCategory,
  targetedCategories,
  totalTargetPct,
} from "../categories/registry";
import { isTargeted } from "../allocation";

describe("category registry", () => {
  it("holds the sixteen categories the product describes", () => {
    expect(CATEGORY_KEYS).toHaveLength(16);
  });

  it("keys each view consistently with its registry entry", () => {
    for (const key of CATEGORY_KEYS) {
      expect(REGISTRY[key].key).toBe(key);
    }
  });

  it("gives every category a title, an accent token and columns", () => {
    for (const key of CATEGORY_KEYS) {
      const view = REGISTRY[key];
      expect(view.title.length).toBeGreaterThan(0);
      expect(view.accent).toMatch(/^cat-/);
      expect(view.columns.length).toBeGreaterThan(0);
      expect(view.empty.headline.length).toBeGreaterThan(0);
    }
  });

  it("returns null for an unknown key rather than throwing", () => {
    expect(getCategory("gold-etf")).toBeNull();
  });

  // DESIGN.md §11: "Don't give a car an allocation drift bar. The type system
  // should prevent it." These assert the config actually holds that line.
  it("keeps depreciating and protective categories out of the targets", () => {
    for (const key of ["vehicles", "jewellery", "insurance-life", "insurance-health", "insurance-motor", "credit-cards"] as const) {
      expect(isTargeted(REGISTRY[key].allocation)).toBe(false);
    }
  });

  it("gives every untargeted category a stated reason instead of a blank", () => {
    for (const key of CATEGORY_KEYS) {
      const allocation = REGISTRY[key].allocation;
      if (!isTargeted(allocation)) {
        expect(allocation.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it("targets only the ten investable categories", () => {
    expect(targetedCategories().map((v) => v.key)).toEqual([
      "savings",
      "deposits",
      "bonds",
      "ppf",
      "mutual-funds",
      "equity-indian",
      "equity-us",
      "equity-dubai",
      "crypto",
      "others",
    ]);
  });

  it("has targets summing to 100%", () => {
    expect(totalTargetPct()).toBe(100);
  });

  it("groups every category into exactly one rail section", () => {
    const grouped = (["investable", "physical", "protection", "liability"] as const).flatMap((g) =>
      categoriesInGroup(g).map((v) => v.key),
    );
    expect(grouped.sort()).toEqual([...CATEGORY_KEYS].sort());
  });
});
