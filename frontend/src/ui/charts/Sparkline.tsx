import { linearScale } from "./scale";

/**
 * Fixed 116×26 for table cells: area fill at 14% opacity, 1.5px stroke, an
 * emphasised endpoint dot. Colour comes from the row's category token, never a
 * hex literal (DESIGN.md §6, §11).
 */
const WIDTH = 116;
const HEIGHT = 26;
const PAD = 3;

export function Sparkline({
  values,
  accent = "ink-2",
  label,
}: {
  values: readonly number[];
  /** A token name such as `cat-savings`. */
  accent?: string;
  label: string;
}) {
  if (values.length < 2) {
    return (
      <span className="text-muted-foreground text-[11px]" aria-label={`${label}: not enough data`}>
        —
      </span>
    );
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = linearScale([0, values.length - 1], WIDTH - PAD * 2);
  // A flat series would divide by zero; give it a nominal band so it draws mid-height.
  const y = linearScale(min === max ? [min - 1, max + 1] : [min, max], HEIGHT - PAD * 2);

  const points = values.map((value, i) => ({
    x: PAD + x.px(i),
    y: HEIGHT - PAD - y.px(value),
  }));

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
  const area = `${line} L${points[points.length - 1].x.toFixed(2)},${HEIGHT - PAD} L${PAD},${HEIGHT - PAD} Z`;
  const last = points[points.length - 1];
  const stroke = `var(--${accent})`;

  return (
    <svg
      width={WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={`${label}: from ${values[0].toLocaleString("en-IN")} to ${values[
        values.length - 1
      ].toLocaleString("en-IN")}`}
      className="overflow-visible"
    >
      <path d={area} fill={stroke} fillOpacity={0.14} stroke="none" />
      <path d={line} fill="none" stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r={2} fill={stroke} />
    </svg>
  );
}
