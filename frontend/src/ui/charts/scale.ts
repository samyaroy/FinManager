/**
 * One scale helper places marks, ticks and labels. No per-chart maths
 * (DESIGN.md §9) — in particular, a time axis puts every tick at its *true*
 * position, so an axis spanning 145 months puts 2028 at 11%, not at an evenly
 * spaced quarter.
 */

export type Scale = {
  /** Domain value → 0–1 along the axis. */
  readonly t: (value: number) => number;
  /** Domain value → pixels within [0, size]. */
  readonly px: (value: number) => number;
  readonly domain: readonly [number, number];
  readonly size: number;
};

export function linearScale(
  domain: readonly [number, number],
  size: number,
  clamp = true,
): Scale {
  const [min, max] = domain;
  const span = max - min || 1;
  const t = (value: number) => {
    const raw = (value - min) / span;
    return clamp ? Math.max(0, Math.min(1, raw)) : raw;
  };
  return { t, px: (value) => t(value) * size, domain, size };
}

/** A scale over ISO dates. Ticks land where the dates actually fall. */
export function timeScale(dates: readonly string[], size: number): Scale {
  const times = dates.map((d) => new Date(d).getTime()).filter((n) => !Number.isNaN(n));
  const min = times.length ? Math.min(...times) : 0;
  const max = times.length ? Math.max(...times) : 1;
  return linearScale([min, max], size);
}

export function scaleTime(scale: Scale, date: string): number {
  return scale.px(new Date(date).getTime());
}

/** A rounded domain ceiling so y-axis labels are readable numbers. */
export function niceCeiling(max: number): number {
  if (max <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(max)));
  const normalised = max / magnitude;
  const step = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10;
  return step * magnitude;
}

/** `count` evenly spaced tick values across a domain. */
export function ticks(domain: readonly [number, number], count = 4): number[] {
  const [min, max] = domain;
  return Array.from({ length: count + 1 }, (_, i) => min + ((max - min) * i) / count);
}

/** Month boundaries inside a date range, for a time axis. */
export function monthTicks(from: string, to: string): { date: string; label: string }[] {
  const start = new Date(from);
  const end = new Date(to);
  const out: { date: string; label: string }[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  while (cursor <= end) {
    out.push({
      date: cursor.toISOString().slice(0, 10),
      label: cursor.toLocaleDateString("en-IN", { month: "short" }),
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return out;
}

/**
 * Where a bar's label goes. Inside once the bar clears ~58% of the track,
 * outside below that — clipped label text is a bug (DESIGN.md §9).
 */
export function labelPlacement(fraction: number): "inside" | "outside" {
  return fraction > 0.58 ? "inside" : "outside";
}
