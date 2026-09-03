/**
 * One calendar for money in and money out — maturities, renewals, servicing and
 * advance tax on the same twelve-month clock (PRODUCT.md §5.7).
 */

import type { CalendarEventDTO } from "../schema";
import { daysFromNow, m } from "./helpers";
import { BONDS, DEPOSITS, POLICIES } from "./portfolio";

const maturities: CalendarEventDTO[] = DEPOSITS.filter((d) => d.status === "active").map((d) => ({
  id: `cal-${d.id}`,
  direction: "in",
  title: `${d.institution} ${d.type}`,
  subtitle: `Booked via ${d.bookedVia}`,
  date: d.matures,
  amount: d.maturityValue,
  categoryKey: "deposits",
  terms: `${d.ratePct}% · opened ${d.opened}`,
}));

const bondMaturities: CalendarEventDTO[] = BONDS.map((b) => ({
  id: `cal-${b.id}`,
  direction: "in" as const,
  title: b.scheme,
  subtitle: b.issuer,
  date: b.matures,
  amount: b.current,
  categoryKey: "bonds",
  terms: `${b.couponPct}% ${b.frequency.replace("_", "-")} · held via ${b.heldVia}`,
}));

const renewals: CalendarEventDTO[] = POLICIES.filter((p) => Number(p.annualPremium.amount) > 0).map(
  (p) => ({
    id: `cal-${p.id}`,
    direction: "out" as const,
    title: p.policy,
    subtitle: `${p.insurer} · ${p.subtype}`,
    date: p.renewal,
    amount: p.annualPremium,
    categoryKey: `insurance-${p.kind}`,
    terms: `Annual premium · cover ${p.cover.amount}`,
  }),
);

const obligations: CalendarEventDTO[] = [
  {
    id: "cal-puc-1",
    direction: "out",
    title: "PUC certificate — KA 05 MJ 8842",
    subtitle: "Emission test, six-monthly",
    date: daysFromNow(29),
    amount: m(120),
    categoryKey: "vehicles",
    terms: "Statutory; driving without one is a fine",
  },
  {
    id: "cal-svc-1",
    direction: "out",
    title: "Baleno periodic service",
    subtitle: "10,000 km interval",
    date: daysFromNow(74),
    amount: m(9_400),
    categoryKey: "vehicles",
    terms: "Estimate from the last invoice",
  },
  {
    id: "cal-reg-1",
    direction: "out",
    title: "Classic 350 registration renewal",
    subtitle: "RC expires before the vehicle does",
    date: daysFromNow(298),
    amount: m(2_600),
    categoryKey: "vehicles",
    terms: "15-year initial registration",
  },
  {
    id: "cal-tax-1",
    direction: "out",
    title: "Advance tax — second instalment",
    subtitle: "Cumulative 45%",
    date: daysFromNow(13),
    amount: m(64_000),
    categoryKey: "tax",
    terms: "Estimate; confirm with your CA",
  },
  {
    id: "cal-tax-2",
    direction: "out",
    title: "Advance tax — third instalment",
    subtitle: "Cumulative 75%",
    date: daysFromNow(104),
    amount: m(58_000),
    categoryKey: "tax",
    terms: "Estimate; confirm with your CA",
  },
  {
    id: "cal-ppf-1",
    direction: "out",
    title: "PPF contribution window closes",
    subtitle: "₹1.5L annual ceiling, 5 April for full-year interest",
    date: daysFromNow(211),
    amount: m(90_000),
    categoryKey: "ppf",
    terms: "Remaining headroom this FY",
  },
];

export const CALENDAR_EVENTS: CalendarEventDTO[] = [
  ...maturities,
  ...bondMaturities,
  ...renewals,
  ...obligations,
].sort((a, b) => a.date.localeCompare(b.date));
