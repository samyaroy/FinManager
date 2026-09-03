import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { Progress } from "@/ui/primitives/Progress";
import { formatMoney } from "@/money/format";
import { money, percentOf, subtract, sum, zero } from "@/money/Money";
import type { Policy } from "@/api/queries/insurance";

/** 80C and 80D headroom, with the old-regime caveat in the panel, not a footnote. */
const CEILINGS = {
  "80C": money("150000"),
  "80D": money("25000"),
} as const;

export function DeductionHeadroom({ policies }: { policies: readonly Policy[] }) {
  const sections = (["80C", "80D"] as const).map((section) => {
    const matching = policies.filter((p) => p.deductionSection === section);
    const used = matching.length ? sum(matching.map((p) => p.annualPremium)) : zero();
    return {
      section,
      used,
      ceiling: CEILINGS[section],
      headroom: subtract(CEILINGS[section], used),
      pct: percentOf(used, CEILINGS[section]),
    };
  });

  return (
    <Card>
      <CardHeader title="Deduction headroom" subtitle="80C and 80D" />
      <div className="divide-y divide-border-soft">
        {sections.map((row) => (
          <div key={row.section} className="px-4 py-3 flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12.5px] font-medium">Section {row.section}</span>
              <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                {formatMoney(row.used)} of {formatMoney(row.ceiling)}
              </span>
            </div>
            <Progress value={Math.min(row.pct, 100)} label={`Section ${row.section} used`} />
            <p className="text-[11.5px] text-muted-foreground">
              {Number(row.headroom.minor) > 0
                ? `${formatMoney(row.headroom)} of headroom left from insurance premiums alone.`
                : "Fully used by insurance premiums before anything else is counted."}
              {row.section === "80C" &&
                " PPF, EPF and ELSS also compete for this same ceiling."}
              {row.section === "80D" &&
                " A separate ₹50,000 is available for senior-citizen parents."}
            </p>
          </div>
        ))}
      </div>
      <CardFooter>
        Both sections exist only under the old regime. Under the new regime these premiums buy
        cover and nothing else — which is not a reason to drop the cover.
      </CardFooter>
    </Card>
  );
}
