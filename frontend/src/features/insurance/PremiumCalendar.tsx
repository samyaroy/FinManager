import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { LadderChart, type LadderRow } from "@/ui/charts/LadderChart";
import { formatMoney } from "@/money/format";
import { sum, zero } from "@/money/Money";
import type { Policy } from "@/api/queries/insurance";

/** Every renewal in the next twelve months, on the same clock as maturities. */
export function PremiumCalendar({ policies }: { policies: readonly Policy[] }) {
  const payable = policies.filter((p) => Number(p.annualPremium.minor) > 0);

  const rows: LadderRow[] = payable
    .map((policy) => ({
      id: policy.id,
      title: policy.policy,
      subtitle: `${policy.insurer} · ${policy.subtype}`,
      date: policy.renewal,
      amount: policy.annualPremium,
      terms: `Cover ${formatMoney(policy.cover, { compact: true })}`,
      accent: policy.kind === "life" ? "cat-ppf" : policy.kind === "health" ? "cat-equity-in" : "cat-vehicle",
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const total = payable.length ? sum(payable.map((p) => p.annualPremium)) : zero();

  return (
    <Card>
      <CardHeader
        title="Premium calendar"
        subtitle="The next twelve months of renewals"
      />
      <div className="px-4 py-3">
        <LadderChart rows={rows} />
      </div>
      <CardFooter>
        {formatMoney(total)} of premium falls due across {payable.length} policies this year.
        Employer group cover is excluded — it costs you nothing and ends with the job.
      </CardFooter>
    </Card>
  );
}
