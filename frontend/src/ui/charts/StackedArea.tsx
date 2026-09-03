import { linearScale, niceCeiling } from "./scale";
import { formatMoney } from "@/money/format";
import { money } from "@/money/Money";

/**
 * The balance history band chart.
 *
 * Two bands — the dominant account against everything else — plus a total line
 * on top. Nine slivers would be unreadable, so the split is deliberate
 * (PRODUCT.md §5.6, DESIGN.md §9).
 */
export type BandPoint = { label: string; dominant: number; rest: number };

const HEIGHT = 190;
const PAD = { top: 12, right: 8, bottom: 22, left: 56 };

export function StackedArea({
  points,
  dominantLabel,
  restLabel,
}: {
  points: readonly BandPoint[];
  dominantLabel: string;
  restLabel: string;
}) {
  if (points.length < 2) return null;

  const width = 640;
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;

  const totals = points.map((p) => p.dominant + p.rest);
  const ceiling = niceCeiling(Math.max(...totals) * 1.08);

  const x = linearScale([0, points.length - 1], plotW);
  const y = linearScale([0, ceiling], plotH);

  const px = (i: number) => PAD.left + x.px(i);
  const py = (v: number) => PAD.top + plotH - y.px(v);

  const bandPath = (upper: (p: BandPoint) => number, lower: (p: BandPoint) => number) => {
    const top = points.map((p, i) => `${i === 0 ? "M" : "L"}${px(i)},${py(upper(p))}`).join(" ");
    const bottom = points
      .map((_, i) => {
        const j = points.length - 1 - i;
        return `L${px(j)},${py(lower(points[j]))}`;
      })
      .slice(1)
      .join(" ");
    return `${top} L${px(points.length - 1)},${py(lower(points[points.length - 1]))} ${bottom} Z`;
  };

  const totalLine = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${px(i)},${py(p.dominant + p.rest)}`)
    .join(" ");

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * ceiling);

  return (
    <figure className="w-full">
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="w-full h-auto"
        role="img"
        aria-label={`Total savings balance over ${points.length} months, from ${formatMoney(
          money(totals[0].toFixed(2)),
        )} to ${formatMoney(money(totals[totals.length - 1].toFixed(2)))}.`}
      >
        {yTicks.map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={py(tick)}
              y2={py(tick)}
              stroke="var(--border-soft)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 8}
              y={py(tick) + 3}
              textAnchor="end"
              className="font-mono"
              fontSize={9.5}
              fill="var(--muted-foreground)"
            >
              {formatMoney(money(tick.toFixed(2)), { compact: true })}
            </text>
          </g>
        ))}

        <path
          d={bandPath((p) => p.dominant, () => 0)}
          fill="var(--cat-savings)"
          fillOpacity={0.55}
        />
        <path
          d={bandPath((p) => p.dominant + p.rest, (p) => p.dominant)}
          fill="var(--cat-deposits)"
          fillOpacity={0.34}
        />
        <path d={totalLine} fill="none" stroke="var(--ink-2)" strokeWidth={1.5} />

        {points.map((p, i) =>
          i % 2 === 0 ? (
            <text
              key={p.label}
              x={px(i)}
              y={HEIGHT - 6}
              textAnchor="middle"
              fontSize={9.5}
              fill="var(--muted-foreground)"
            >
              {p.label}
            </text>
          ) : null,
        )}
      </svg>

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <i className="size-2 rounded-[2px]" style={{ background: "var(--cat-savings)" }} />
          {dominantLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="size-2 rounded-[2px]" style={{ background: "var(--cat-deposits)" }} />
          {restLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-px w-4" style={{ background: "var(--ink-2)" }} />
          Total
        </span>
      </figcaption>
    </figure>
  );
}
