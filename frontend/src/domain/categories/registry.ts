/**
 * The config that replaces sixteen pages.
 *
 * Every rail entry, every category detail view and every allocation target
 * resolves through this map. Adding a category is one file plus one line here —
 * no route, no component (README, "Add an asset category").
 */

import { bonds } from "./bonds";
import { creditCards } from "./creditCards";
import { crypto } from "./crypto";
import { deposits } from "./deposits";
import { equityDubai } from "./equityDubai";
import { equityIndian } from "./equityIndian";
import { equityUS } from "./equityUS";
import { insuranceHealth } from "./insuranceHealth";
import { insuranceLife } from "./insuranceLife";
import { insuranceMotor } from "./insuranceMotor";
import { jewellery } from "./jewellery";
import { mutualFunds } from "./mutualFunds";
import { others } from "./others";
import { ppf } from "./ppf";
import { savings } from "./savings";
import { vehicles } from "./vehicles";
import { isTargeted } from "../allocation";
import type { AnyCategoryView, RailGroup } from "./types";

export const REGISTRY = {
  savings,
  deposits,
  bonds,
  ppf,
  "mutual-funds": mutualFunds,
  "equity-indian": equityIndian,
  "equity-us": equityUS,
  "equity-dubai": equityDubai,
  crypto,
  others,
  vehicles,
  jewellery,
  "insurance-life": insuranceLife,
  "insurance-health": insuranceHealth,
  "insurance-motor": insuranceMotor,
  "credit-cards": creditCards,
} satisfies Record<string, AnyCategoryView>;

export type CategoryKey = keyof typeof REGISTRY;

export const CATEGORY_KEYS = Object.keys(REGISTRY) as CategoryKey[];

export function getCategory(key: string): AnyCategoryView | null {
  return (REGISTRY as Record<string, AnyCategoryView>)[key] ?? null;
}

export function isCategoryKey(key: string): key is CategoryKey {
  return key in REGISTRY;
}

/** Rail order, grouped. The rail renders these headings in this sequence. */
export const RAIL_ORDER: RailGroup[] = ["investable", "physical", "protection", "liability"];

export function categoriesInGroup(group: RailGroup): AnyCategoryView[] {
  return CATEGORY_KEYS.map((key) => REGISTRY[key] as AnyCategoryView).filter(
    (view) => view.group === group,
  );
}

/**
 * The categories that take part in the allocation maths. Physical and
 * protective categories cannot appear here — their policy is untargeted and the
 * type refuses to give them a target percentage.
 */
export function targetedCategories(): AnyCategoryView[] {
  return CATEGORY_KEYS.map((key) => REGISTRY[key] as AnyCategoryView).filter((view) =>
    isTargeted(view.allocation),
  );
}

/** Targets should describe a whole portfolio; this is what they currently sum to. */
export function totalTargetPct(): number {
  return targetedCategories().reduce(
    (sum, view) => sum + (isTargeted(view.allocation) ? view.allocation.targetPct : 0),
    0,
  );
}
