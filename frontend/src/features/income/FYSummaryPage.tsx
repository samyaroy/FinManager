import { Card, CardHeader } from "@/ui/primitives/Card";
import { Progress } from "@/ui/primitives/Progress";
import { StatTiles } from "@/ui/primitives/StatTile";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { Disclaimer, NotesCard, PageHeading, SplitRow } from "@/ui/layout/Panels";
import { FYSelector } from "./FYSelector";
import { IncomeByKind } from "./IncomeByKind";
import { useIncomeSummary } from "@/api/queries/income";
import { useFY } from "@/app/FYProvider";
import { fractionElapsed } from "@/domain/financialYear";
import { formatMoney, formatPercent } from "@/money/format";
import { percentOf } from "@/money/Money";

export default function FYSummaryPage() {
  const { fy } = useFY();
  const summary = useIncomeSummary(fy.label);

  if (summary.error) {
    return <ErrorState error={summary.error} what="the FY summary" onRetry={() => summary.refetch()} />;
  }

  const elapsed = fractionElapsed(fy) * 100;
  const data = summary.data;

  return (
    <>
      <PageHeading
        title={`${fy.label} summary`}
        subtitle="1 April to 31 March · gross income logged and tax already paid"
        action={<FYSelector />}
      />

      <Card elevated>
        <CardHeader
          title="Year to date"
          subtitle={`${formatPercent(elapsed, 0)} of the financial year elapsed`}
        />
        <div className="px-4 py-4 flex flex-col gap-3">
          {summary.isLoading || !data ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
                <div>
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    Gross income logged
                  </p>
                  <Amount
                    value={data.grossLogged}
                    className="font-display font-bold text-[clamp(1.8rem,3.4vw,2.6rem)] tracking-[-0.035em] block mt-1"
                  />
                </div>
                <div>
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    Net of TDS
                  </p>
                  <Amount value={data.netOfTds} className="text-[19px] block mt-1" />
                </div>
              </div>

              <Progress value={elapsed} label="Financial year elapsed" />
              <p className="text-[11.5px] text-muted-foreground">
                At this run rate the year lands around{" "}
                <Amount value={data.projectedLanding} compact className="text-ink-2" />. That is an
                extrapolation from what has been logged, not a forecast of what you will earn.
              </p>
            </>
          )}
        </div>
      </Card>

      <StatTiles
        tiles={
          data
            ? [
                { label: "Gross logged", value: <Amount value={data.grossLogged} compact /> },
                {
                  label: "Taxable",
                  value: <Amount value={data.taxable} compact />,
                  sub: `${formatPercent(percentOf(data.taxable, data.grossLogged), 0)} of gross`,
                },
                { label: "TDS deducted", value: <Amount value={data.tdsDeducted} compact /> },
                {
                  label: "Auto-posted",
                  value: <Amount value={data.autoPosted} compact />,
                  sub: `${formatPercent(percentOf(data.autoPosted, data.grossLogged), 0)} logged itself`,
                },
                { label: "Advance tax paid", value: <Amount value={data.advanceTaxPaid} compact /> },
              ]
            : [
                { label: "Gross logged", value: <Skeleton className="h-5 w-20" /> },
                { label: "Taxable", value: <Skeleton className="h-5 w-20" /> },
                { label: "TDS deducted", value: <Skeleton className="h-5 w-20" /> },
                { label: "Auto-posted", value: <Skeleton className="h-5 w-20" /> },
                { label: "Advance tax paid", value: <Skeleton className="h-5 w-20" /> },
              ]
        }
      />

      <IncomeByKind summary={data} isLoading={summary.isLoading} />

      <SplitRow>
        <NotesCard
          panel={{
            title: "What this year looks like",
            notes: [
              {
                heading: "Most of the logging is automatic",
                body: data
                  ? `${formatMoney(data.autoPosted)} of ${formatMoney(data.grossLogged)} posted itself from instruments already in the portfolio — interest, coupons and dividends. Only salary, reimbursements and professional fees are typed in.`
                  : "Interest, coupons and dividends post themselves from instruments already in the portfolio.",
              },
              {
                heading: "Professional income carries its own TDS section",
                body: "Fees are deducted under 194J at 10%, separately from salary under 192. Both credit against the same PAN and both appear in Form 26AS.",
              },
              {
                heading: "Reimbursements are logged but not taxed",
                body: "They are recorded so the bank credit reconciles, and marked non-taxable so they never reach the taxable total.",
              },
            ],
          }}
        />
        <Card>
          <CardHeader title="Salary handling" subtitle="Why this mode defaults to blurred" />
          <div className="px-4 py-3 flex flex-col gap-2 text-[11.5px] text-muted-foreground leading-relaxed">
            <p>
              Income and TDS are encrypted at the column, with the key held outside the database.
            </p>
            <p>
              Income never enters a provider call. Every other number in this app gets sent outward
              to look something up; income has nothing to look up, so it is structurally excluded
              rather than merely omitted.
            </p>
            <p>
              Blur defaults on in this mode. Toggle it in the header when you are somewhere private.
            </p>
          </div>
        </Card>
      </SplitRow>

      <Disclaimer>
        Tax figures throughout this mode are estimates based on rules that change with every
        Budget. Check them with a CA before acting on them.
      </Disclaimer>
    </>
  );
}
