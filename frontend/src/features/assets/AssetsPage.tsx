import { Card, CardHeader } from "@/ui/primitives/Card";
import { StatTiles } from "@/ui/primitives/StatTile";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { NotesCard, PageHeading, SplitRow } from "@/ui/layout/Panels";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { CategoryTable } from "@/features/categories/CategoryTable";
import { DepreciationCurve } from "./DepreciationCurve";
import { usePhysicalAssets } from "@/api/queries/instruments";
import { jewellery } from "@/domain/categories/jewellery";
import { vehicles as vehiclesView } from "@/domain/categories/vehicles";
import { subtract, sum, zero } from "@/money/Money";

/**
 * Vehicles and jewellery. Explicitly outside the allocation targets, and the UI
 * says so rather than leaving a gap (PRODUCT.md §5.4).
 */
export default function AssetsPage() {
  const query = usePhysicalAssets();
  const rows = query.data ?? [];

  if (query.error) {
    return <ErrorState error={query.error} what="physical assets" onRetry={() => query.refetch()} />;
  }

  const vehicles = rows.filter((r) => r.kind === "vehicle");
  const jewelleryRows = rows.filter((r) => r.kind === "jewellery");
  const valueNow = rows.length ? sum(rows.map((r) => r.valueNow)) : zero();
  const paid = rows.length ? sum(rows.map((r) => r.paid)) : zero();

  return (
    <>
      <FreshnessBar />
      <PageHeading
        title="Assets"
        subtitle="Physical assets — outside the allocation targets by design"
      />

      <StatTiles
        tiles={[
          { label: "Value now", value: <Amount value={valueNow} compact />, sub: `${rows.length} items` },
          { label: "Paid", value: <Amount value={paid} compact /> },
          {
            label: "Net change",
            value: <Delta value={subtract(valueNow, paid)} compact />,
            sub: "Vehicles fall, gold rises",
          },
          { label: "Vehicles", value: String(vehicles.length) },
          { label: "Jewellery", value: String(jewelleryRows.length) },
        ]}
      />

      <Card>
        <CardHeader title="Vehicles" subtitle={`${vehicles.length} recorded`} />
        <CategoryTable
          columns={vehiclesView.columns}
          rows={vehicles}
          caption="Vehicles with acquisition cost and current value"
          isLoading={query.isLoading}
          defaultSortKey="valueNow"
        />
      </Card>

      <SplitRow>
        <DepreciationCurve vehicles={vehicles} />
        {vehiclesView.notes && <NotesCard panel={vehiclesView.notes} />}
      </SplitRow>

      <Card>
        <CardHeader title="Jewellery" subtitle={`${jewelleryRows.length} recorded`} />
        <CategoryTable
          columns={jewellery.columns}
          rows={jewelleryRows}
          caption="Jewellery with valuation method and current value"
          isLoading={query.isLoading}
          defaultSortKey="valueNow"
        />
      </Card>
    </>
  );
}
