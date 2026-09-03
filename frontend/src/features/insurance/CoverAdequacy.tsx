import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { Progress } from "@/ui/primitives/Progress";
import { formatMoney } from "@/money/format";
import { money, percentOf, sum, zero, type Money } from "@/money/Money";
import type { Policy } from "@/api/queries/insurance";

/**
 * Cover in force against rule-of-thumb benchmarks, presented as conventions
 * rather than advice (PRODUCT.md §5.5).
 */
const BENCHMARKS = [
  {
    key: "life",
    label: "Life cover",
    benchmark: money("29520000"),
    note: "Ten times annual income is a common convention. It ignores existing assets and how many people actually depend on you.",
  },
  {
    key: "health",
    label: "Health cover",
    benchmark: money("1500000"),
    note: "₹10–15 lakh of floater cover is a common metro convention, usually with a super top-up above it.",
  },
] as const;

export function CoverAdequacy({ policies }: { policies: readonly Policy[] }) {
  const coverFor = (kind: string): Money => {
    const matching = policies.filter((p) => p.kind === kind);
    return matching.length ? sum(matching.map((p) => p.cover)) : zero();
  };

  return (
    <Card>
      <CardHeader title="Cover adequacy" subtitle="Against conventions, not advice" />
      <div className="divide-y divide-border-soft">
        {BENCHMARKS.map((benchmark) => {
          const inForce = coverFor(benchmark.key);
          const pct = percentOf(inForce, benchmark.benchmark);
          return (
            <div key={benchmark.key} className="px-4 py-3 flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[12.5px] font-medium">{benchmark.label}</span>
                <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                  {formatMoney(inForce, { compact: true })} of{" "}
                  {formatMoney(benchmark.benchmark, { compact: true })}
                </span>
              </div>
              <Progress
                value={Math.min(pct, 100)}
                label={`${benchmark.label} against the benchmark`}
              />
              <p className="text-[11.5px] text-muted-foreground leading-relaxed">
                {benchmark.note}
              </p>
            </div>
          );
        })}
      </div>
      <CardFooter>
        These are conventions in wide circulation, not a recommendation. Adequate cover depends on
        dependants, liabilities and existing assets, none of which a multiple of income knows about.
      </CardFooter>
    </Card>
  );
}
