import { cn } from "@/lib/cn";
import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { IRDAI_SLABS, slabFor } from "@/domain/categories/vehicles";
import type { PhysicalAsset } from "@/api/queries/instruments";

/**
 * The IRDAI depreciation slab as bands, with each vehicle marked in its current
 * band (PRODUCT.md §5.4). Reuses the spread-bar shape with the active band
 * highlighted (DESIGN.md §9).
 */
export function DepreciationCurve({ vehicles }: { vehicles: readonly PhysicalAsset[] }) {
  const occupants = new Map<string, PhysicalAsset[]>();
  for (const vehicle of vehicles) {
    const slab = slabFor(vehicle.acquired);
    occupants.set(slab.label, [...(occupants.get(slab.label) ?? []), vehicle]);
  }

  return (
    <Card>
      <CardHeader
        title="Depreciation curve"
        subtitle="IRDAI slab for own-damage cover"
      />
      <div className="px-4 py-3 divide-y divide-border-soft">
        {IRDAI_SLABS.map((slab) => {
          const here = occupants.get(slab.label) ?? [];
          const active = here.length > 0;
          return (
            <div
              key={slab.label}
              className="grid grid-cols-[120px_1fr_auto] items-center gap-3 py-1.5"
            >
              <span
                className={cn(
                  "text-[11.5px] truncate",
                  active ? "text-foreground font-medium" : "text-muted-foreground",
                )}
              >
                {slab.label}
              </span>
              <div className="relative h-[19px] rounded bg-secondary border border-border-soft">
                <div
                  className={cn("absolute inset-y-px left-px rounded-[3px]")}
                  style={{
                    width: `calc(${slab.depreciationPct}% - 2px)`,
                    background: active ? "var(--cat-vehicle)" : "var(--border)",
                    opacity: active ? 0.9 : 0.7,
                  }}
                />
                {active && (
                  <span className="absolute inset-y-0 left-2 flex items-center text-[10px] text-background font-medium truncate max-w-[70%]">
                    {here.map((v) => v.item.split(" ").slice(-2).join(" ")).join(", ")}
                  </span>
                )}
              </div>
              <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                {slab.depreciationPct}%
              </span>
            </div>
          );
        })}
      </div>
      <CardFooter>
        The table stops at five years. Beyond that the insured declared value is agreed with the
        insurer rather than derived from a slab.
      </CardFooter>
    </Card>
  );
}
