import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { CellView } from "@/ui/money/CellView";
import type { CategoryRowBase, ColumnDef } from "@/domain/categories/types";

/**
 * The one table every category renders through. Sorting is available on any
 * column that declares a `sortValue` (PRODUCT.md §9); the rest are labels and
 * are not sortable, which is a deliberate signal rather than an oversight.
 */
export function CategoryTable<R extends CategoryRowBase>({
  columns,
  rows,
  caption,
  isLoading,
  defaultSortKey,
  groupBy,
  groupMeta,
}: {
  columns: readonly ColumnDef<R>[];
  rows: readonly R[];
  caption: string;
  isLoading?: boolean;
  defaultSortKey?: string;
  /** Optional grouping, used by Holdings to band rows by asset class. */
  groupBy?: (row: R) => string;
  groupMeta?: (group: string, rows: readonly R[]) => React.ReactNode;
}) {
  const [sort, setSort] = useState<{ key: string; direction: "asc" | "desc" } | null>(
    defaultSortKey ? { key: defaultSortKey, direction: "desc" } : null,
  );

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((c) => c.key === sort.key);
    if (!column?.sortValue) return rows;
    const direction = sort.direction === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const left = column.sortValue!(a);
      const right = column.sortValue!(b);
      if (typeof left === "string" || typeof right === "string") {
        return String(left).localeCompare(String(right)) * direction;
      }
      return (left - right) * direction;
    });
  }, [rows, sort, columns]);

  const grouped = useMemo(() => {
    if (!groupBy) return null;
    const map = new Map<string, R[]>();
    for (const row of sorted) {
      const key = groupBy(row);
      map.set(key, [...(map.get(key) ?? []), row]);
    }
    return [...map.entries()];
  }, [sorted, groupBy]);

  if (isLoading) return <TableSkeleton rows={6} columns={Math.min(columns.length, 7)} />;

  const toggleSort = (key: string) =>
    setSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === "desc" ? "asc" : "desc" }
        : { key, direction: "desc" },
    );

  const headerRow = (
    <THead>
      <tr>
        {columns.map((column) => (
          <TH
            key={column.key}
            align={column.align}
            className={cn(column.secondary && "hidden md:table-cell")}
            aria-sort={
              sort?.key === column.key
                ? sort.direction === "asc"
                  ? "ascending"
                  : "descending"
                : undefined
            }
          >
            {column.sortValue ? (
              <button
                type="button"
                onClick={() => toggleSort(column.key)}
                className={cn(
                  "inline-flex items-center gap-1 uppercase tracking-[0.1em] hover:text-foreground transition-colors",
                  column.align === "right" && "flex-row-reverse",
                  sort?.key === column.key && "text-foreground",
                )}
              >
                {column.header}
                {sort?.key === column.key &&
                  (sort.direction === "asc" ? (
                    <ChevronUp className="size-3" />
                  ) : (
                    <ChevronDown className="size-3" />
                  ))}
              </button>
            ) : (
              column.header
            )}
          </TH>
        ))}
      </tr>
    </THead>
  );

  const bodyRow = (row: R) => (
    <TR key={row.id}>
      {columns.map((column, index) => (
        <TD
          key={column.key}
          align={column.align}
          mono={index > 0}
          className={cn(column.secondary && "hidden md:table-cell", index === 0 && "min-w-[160px]")}
        >
          <CellView cell={column.cell(row)} />
        </TD>
      ))}
    </TR>
  );

  return (
    <Table caption={caption}>
      {headerRow}
      {grouped ? (
        grouped.map(([group, groupRows]) => (
          <TBody key={group}>
            <tr className="bg-secondary/70">
              <th
                scope="colgroup"
                colSpan={columns.length}
                className="px-3 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-2 border-y border-border-soft"
              >
                <span className="flex items-center gap-2">
                  {group}
                  {groupMeta && (
                    <span className="font-normal normal-case tracking-normal text-muted-foreground">
                      {groupMeta(group, groupRows)}
                    </span>
                  )}
                </span>
              </th>
            </tr>
            {groupRows.map(bodyRow)}
          </TBody>
        ))
      ) : (
        <TBody>{sorted.map(bodyRow)}</TBody>
      )}
    </Table>
  );
}
