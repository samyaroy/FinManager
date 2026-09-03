import { Card, CardHeader } from "@/ui/primitives/Card";
import { StatTiles } from "@/ui/primitives/StatTile";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { BarSeries, type Bar } from "@/ui/charts/BarSeries";
import { Disclaimer, NotesCard, PageHeading, SplitRow } from "@/ui/layout/Panels";
import { FYSelector } from "@/features/income/FYSelector";
import { AdvanceTaxLadder } from "./AdvanceTaxLadder";
import { DocumentTracker } from "./DocumentTracker";
import { ForeignDisclosure } from "./ForeignDisclosure";
import { useTaxSources } from "@/api/queries/tax";
import { useFY } from "@/app/FYProvider";
import { sum, zero } from "@/money/Money";

export default function TaxPage() {
  const { fy } = useFY();
  const sources = useTaxSources(fy.label);
  const rows = sources.data ?? [];

  if (sources.error) {
    return <ErrorState error={sources.error} what="tax data" onRetry={() => sources.refetch()} />;
  }

  const projected = rows.length ? sum(rows.map((r) => r.projectedFy)) : zero();
  const tdsSoFar = rows.length ? sum(rows.map((r) => r.tdsSoFar)) : zero();
  const nonSalary = rows.filter((r) => r.section !== "192");

  const bars: Bar[] = nonSalary.map((row, index) => ({
    key: row.id,
    label: row.source.split("—")[0].trim().split(" ").slice(0, 2).join(" "),
    value: row.projectedFy,
    accent: ["cat-bonds", "cat-ppf", "cat-mf", "cat-deposits", "cat-equity-us", "cat-other"][index % 6],
  }));

  return (
    <>
      <PageHeading
        title="TDS & tax"
        subtitle={`${fy.label} · estimates, not a filing`}
        action={<FYSelector />}
      />

      <StatTiles
        tiles={[
          { label: "Projected income", value: <Amount value={projected} compact />, sub: `${rows.length} sources` },
          { label: "TDS so far", value: <Amount value={tdsSoFar} compact /> },
          { label: "Non-salary sources", value: String(nonSalary.length) },
          { label: "Sections in play", value: String(new Set(rows.map((r) => r.section)).size) },
        ]}
      />

      <Card>
        <CardHeader title="Income sources" subtitle="Section, projection, treatment and TDS" />
        {sources.isLoading ? (
          <TableSkeleton rows={7} columns={5} />
        ) : (
          <Table caption="Income sources with their TDS sections and thresholds">
            <THead>
              <tr>
                <TH>Source</TH>
                <TH>Section</TH>
                <TH align="right">Projected FY</TH>
                <TH className="hidden md:table-cell">Treatment</TH>
                <TH align="right" className="hidden md:table-cell">TDS threshold</TH>
                <TH align="right">TDS so far</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((row) => (
                <TR key={row.id}>
                  <TD className="font-medium">{row.source}</TD>
                  <TD>
                    <Badge variant="secondary">{row.section}</Badge>
                  </TD>
                  <TD align="right" mono>
                    <Amount value={row.projectedFy} compact />
                  </TD>
                  <TD className="hidden md:table-cell text-[11.5px] text-muted-foreground">
                    {row.treatment}
                  </TD>
                  <TD align="right" mono className="hidden md:table-cell">
                    {row.tdsThreshold ? (
                      <Amount value={row.tdsThreshold} />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TD>
                  <TD align="right" mono>
                    <Amount value={row.tdsSoFar} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <SplitRow>
        <Card>
          <CardHeader title="Non-salary income" subtitle="Projected for the year" />
          <div className="px-4 py-3">
            <BarSeries bars={bars} />
          </div>
        </Card>
        <AdvanceTaxLadder />
      </SplitRow>

      <ForeignDisclosure />
      <DocumentTracker />

      <SplitRow>
        <NotesCard
          panel={{
            title: "Two calendars, one return",
            notes: [
              {
                heading: "Everything else is April to March",
                body: "Income, TDS and advance tax all run on the financial year. Schedule FA alone runs on the calendar year, which is why that panel is labelled separately.",
              },
              {
                heading: "Form 67 precedes the return",
                body: "Foreign tax credit requires Form 67 filed before the ITR. Filed afterwards, the credit is forfeited — the tax paid abroad is simply lost.",
              },
              {
                heading: "Foreign assets mean ITR-2",
                body: "A single foreign share rules out ITR-1 regardless of value. The disclosure is not value-gated.",
              },
            ],
          }}
        />
        <Card>
          <CardHeader title="Salary handling" subtitle="How income is stored" />
          <div className="px-4 py-3 flex flex-col gap-2 text-[11.5px] text-muted-foreground leading-relaxed">
            <p>Income and TDS columns are encrypted at the column, with the key held outside the database.</p>
            <p>
              Income never enters a provider call signature. Every other number here gets sent
              outward to look something up; income has nothing to look up, so it is excluded
              structurally rather than by convention.
            </p>
            <p>Blur defaults on throughout income mode.</p>
          </div>
        </Card>
      </SplitRow>

      <Disclaimer>
        These are estimates on rules that change with every Budget, not a return and not advice.
        Check anything you intend to act on with a CA.
      </Disclaimer>
    </>
  );
}
