import { NavLink } from "react-router-dom";
import { cn } from "@/lib/cn";
import { Amount } from "@/ui/money/Amount";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { RAIL_ORDER, categoriesInGroup } from "@/domain/categories/registry";
import { RAIL_GROUP_LABEL } from "@/domain/categories/types";
import { INCOME_KIND_LABEL } from "@/api/queries/income";
import type { AllocationEntry } from "@/api/queries/networth";
import type { Mode } from "@/app/mode";
import { formatMoney } from "@/money/format";
import type { IncomeSummary } from "@/api/queries/income";

/**
 * Grouped, clickable, each entry showing a colour swatch, label and current
 * value. Every entry opens a category detail view (PRODUCT.md §4).
 */
export function Rail({
  mode,
  allocation,
  income,
  isLoading,
  onNavigate,
}: {
  mode: Mode;
  allocation?: AllocationEntry[];
  income?: IncomeSummary;
  isLoading: boolean;
  onNavigate?: () => void;
}) {
  if (mode === "income") {
    return <IncomeRail income={income} isLoading={isLoading} />;
  }

  const valueFor = (key: string) => allocation?.find((entry) => entry.key === key)?.current;

  return (
    <nav aria-label="Categories" className="flex flex-col gap-4 py-4">
      {RAIL_ORDER.map((group) => {
        const categories = categoriesInGroup(group);
        if (categories.length === 0) return null;
        return (
          <section key={group} className="flex flex-col gap-0.5">
            <h2 className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {RAIL_GROUP_LABEL[group]}
            </h2>
            {categories.map((category) => {
              const value = valueFor(category.key);
              return (
                <NavLink
                  key={category.key}
                  to={`/networth/category/${category.key}`}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      "group mx-1.5 flex items-center gap-2 rounded-md px-2 h-[30px] text-[12.5px] transition-colors",
                      "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1",
                      isActive
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-secondary text-ink-2",
                    )
                  }
                >
                  <i
                    aria-hidden
                    className="size-[7px] rounded-[2px] shrink-0"
                    style={{ background: `var(--${category.accent})` }}
                  />
                  <span className="truncate">{category.title}</span>
                  <span className="ml-auto shrink-0 text-[11.5px]">
                    {isLoading ? (
                      <Skeleton className="h-3 w-12" />
                    ) : value ? (
                      <Amount value={value} compact className="text-muted-foreground group-hover:text-foreground" />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </span>
                </NavLink>
              );
            })}
          </section>
        );
      })}
    </nav>
  );
}

/** Income mode swaps the rail entirely: income kinds and tax paid. */
function IncomeRail({ income, isLoading }: { income?: IncomeSummary; isLoading: boolean }) {
  return (
    <nav aria-label="Income breakdown" className="flex flex-col gap-4 py-4">
      <section className="flex flex-col gap-0.5">
        <h2 className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Income kinds
        </h2>
        {isLoading || !income
          ? Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="mx-1.5 flex items-center gap-2 px-2 h-[30px]">
                <Skeleton className="h-3 w-full" />
              </div>
            ))
          : income.byKind.map((kind) => (
              <div
                key={kind.kind}
                className="mx-1.5 flex items-center gap-2 rounded-md px-2 h-[30px] text-[12.5px] text-ink-2"
              >
                <i
                  aria-hidden
                  className="size-[7px] rounded-[2px] shrink-0"
                  style={{ background: `var(--cat-${kind.kind === "salary" ? "savings" : kind.kind === "professional" ? "deposits" : kind.kind === "interest" ? "bonds" : kind.kind === "coupon" ? "ppf" : kind.kind === "dividend" ? "mf" : "other"})` }}
                />
                <span className="truncate">{INCOME_KIND_LABEL[kind.kind]}</span>
                <span className="ml-auto shrink-0 text-[11.5px] text-muted-foreground">
                  <Amount value={kind.amount} compact />
                </span>
              </div>
            ))}
      </section>

      <section className="flex flex-col gap-0.5">
        <h2 className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Tax paid
        </h2>
        {isLoading || !income ? (
          <div className="mx-1.5 px-2 h-[30px] flex items-center">
            <Skeleton className="h-3 w-full" />
          </div>
        ) : (
          <>
            <RailFigure label="TDS deducted" value={formatMoney(income.tdsDeducted, { compact: true })} />
            <RailFigure label="Advance tax" value={formatMoney(income.advanceTaxPaid, { compact: true })} />
            <RailFigure label="Auto-posted" value={formatMoney(income.autoPosted, { compact: true })} />
          </>
        )}
      </section>
    </nav>
  );
}

function RailFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="mx-1.5 flex items-center gap-2 rounded-md px-2 h-[30px] text-[12.5px] text-ink-2">
      <span className="truncate">{label}</span>
      <span
        data-blurable
        className="ml-auto shrink-0 font-mono text-[11.5px] tabular-nums text-muted-foreground"
      >
        {value}
      </span>
    </div>
  );
}
