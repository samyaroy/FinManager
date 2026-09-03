import { Navigate, useParams } from "react-router-dom";
import { Card, CardHeader } from "@/ui/primitives/Card";
import { StatTiles, type Tile } from "@/ui/primitives/StatTile";
import { EmptyState, ErrorState } from "@/ui/primitives/States";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { CellView } from "@/ui/money/CellView";
import { NotesCard, ObservationList, SplitRow } from "@/ui/layout/Panels";
import { CategoryHeader } from "./CategoryHeader";
import { CategorySpread } from "./CategorySpread";
import { CategoryTable } from "./CategoryTable";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { getCategory } from "@/domain/categories/registry";
import { useNetWorth } from "@/api/queries/networth";
import { sum, zero } from "@/money/Money";
import type { CategoryRowBase, Observation } from "@/domain/categories/types";

/**
 * ONE component renders all sixteen categories.
 *
 * Everything that differs between them — columns, stat tiles, spreads,
 * observations, the allocation policy — comes from the registry entry. There is
 * no per-category component anywhere in this codebase.
 */
export default function CategoryPage() {
  const { categoryKey = "" } = useParams();
  const view = getCategory(categoryKey);

  if (!view) return <Navigate to="/networth" replace />;
  return <CategoryView key={categoryKey} view={view} />;
}

function CategoryView({ view }: { view: ReturnType<typeof getCategory> & object }) {
  const query = view.useData();
  const netWorth = useNetWorth();

  const rows: CategoryRowBase[] = query.data ?? [];
  const total = rows.length ? sum(rows.map((row) => view.valueOf(row))) : zero();
  const invested =
    view.investedOf && rows.length ? sum(rows.map((row) => view.investedOf!(row))) : null;

  if (query.error) {
    return <ErrorState error={query.error} what={view.title.toLowerCase()} />;
  }

  const observations = query.isLoading
    ? []
    : (view.observations
        .map((build) => build(rows))
        .filter(Boolean) as Observation[]);

  const tiles: Tile[] = view.stats.map((stat) => ({
    label: stat.label,
    value: query.isLoading ? <Skeleton className="h-5 w-20" /> : <CellView cell={stat.value(rows)} />,
    sub: query.isLoading ? undefined : stat.sub?.(rows),
  }));

  return (
    <>
      <FreshnessBar />

      <CategoryHeader
        view={view}
        total={total}
        invested={invested}
        investableTotal={netWorth.data?.investable ?? null}
      />

      {view.stats.length > 0 && <StatTiles tiles={tiles} />}

      {!query.isLoading && rows.length === 0 ? (
        <Card>
          <CardHeader title={view.title} subtitle="Nothing recorded yet" />
          <EmptyState
            headline={view.empty.headline}
            detail={view.empty.detail}
            actionLabel={view.empty.actionLabel}
          />
        </Card>
      ) : (
        <>
          {view.spreads.length > 0 && (
            <div className="grid lg:grid-cols-2 gap-4 items-start">
              {view.spreads.map((spread) => (
                <CategorySpread key={spread.title} spread={spread} rows={rows} />
              ))}
            </div>
          )}

          <SplitRow>
            <Card>
              <CardHeader
                title={`${view.title} detail`}
                subtitle={query.isLoading ? "Loading" : `${rows.length} rows`}
              />
              <CategoryTable
                columns={view.columns}
                rows={rows}
                caption={`${view.title} holdings`}
                isLoading={query.isLoading}
                defaultSortKey={
                  view.columns.find((column) => column.align === "right" && column.sortValue)?.key
                }
              />
            </Card>

            <div className="flex flex-col gap-4">
              <Card>
                <CardHeader title="Observations" subtitle="Derived from these rows" />
                {query.isLoading ? (
                  <div className="p-4 flex flex-col gap-3">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : (
                  <ObservationList observations={observations} />
                )}
              </Card>

              {view.notes && <NotesCard panel={view.notes} />}
            </div>
          </SplitRow>
        </>
      )}
    </>
  );
}
