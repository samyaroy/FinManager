import { Card, CardHeader } from "@/ui/primitives/Card";
import { StatTiles } from "@/ui/primitives/StatTile";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { Disclaimer, NotesCard, PageHeading, SplitRow } from "@/ui/layout/Panels";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { CategoryTable } from "@/features/categories/CategoryTable";
import { CoverAdequacy } from "./CoverAdequacy";
import { DeductionHeadroom } from "./DeductionHeadroom";
import { PremiumCalendar } from "./PremiumCalendar";
import { useInsurance } from "@/api/queries/insurance";
import { insuranceLife } from "@/domain/categories/insuranceLife";
import { insuranceHealth } from "@/domain/categories/insuranceHealth";
import { insuranceMotor } from "@/domain/categories/insuranceMotor";
import { sum, zero } from "@/money/Money";

export default function InsurancePage() {
  const query = useInsurance();
  const policies = query.data ?? [];

  if (query.error) {
    return <ErrorState error={query.error} what="policies" onRetry={() => query.refetch()} />;
  }

  const life = policies.filter((p) => p.kind === "life");
  const health = policies.filter((p) => p.kind === "health");
  const motor = policies.filter((p) => p.kind === "motor");
  const premium = policies.length ? sum(policies.map((p) => p.annualPremium)) : zero();
  const missingNominee = policies.filter((p) => !p.nominee).length;

  return (
    <>
      <FreshnessBar />
      <PageHeading title="Insurance" subtitle="Cover in force, premiums due and deduction headroom" />

      <StatTiles
        tiles={[
          { label: "Policies", value: String(policies.length), sub: `${life.length} life · ${health.length} health · ${motor.length} motor` },
          {
            label: "Life cover",
            value: <Amount value={life.length ? sum(life.map((p) => p.cover)) : zero()} compact />,
          },
          {
            label: "Health cover",
            value: <Amount value={health.length ? sum(health.map((p) => p.cover)) : zero()} compact />,
          },
          { label: "Annual premium", value: <Amount value={premium} /> },
          {
            label: "Missing nominee",
            value: String(missingNominee),
            sub: missingNominee > 0 ? "Delays a claim" : "All recorded",
          },
        ]}
      />

      <SplitRow>
        <CoverAdequacy policies={policies} />
        <DeductionHeadroom policies={policies} />
      </SplitRow>

      {(
        [
          ["Life", insuranceLife, life],
          ["Health", insuranceHealth, health],
          ["Motor", insuranceMotor, motor],
        ] as const
      ).map(([label, view, rows]) => (
        <Card key={label}>
          <CardHeader title={`${label} policies`} subtitle={`${rows.length} in force`} />
          <CategoryTable
            columns={view.columns}
            rows={rows}
            caption={`${label} insurance policies`}
            isLoading={query.isLoading}
          />
        </Card>
      ))}

      <SplitRow>
        <PremiumCalendar policies={policies} />
        {insuranceLife.notes && <NotesCard panel={insuranceLife.notes} />}
      </SplitRow>

      <Disclaimer>
        Cover-adequacy benchmarks on this page are conventions in wide circulation, not advice.
        Deduction figures are estimates under the old regime and change with every Budget — check
        them with a CA before relying on them.
      </Disclaimer>
    </>
  );
}
