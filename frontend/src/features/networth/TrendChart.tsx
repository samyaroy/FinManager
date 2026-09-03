import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TrendPoint } from "@/api/queries/networth";
import { formatMoney } from "@/money/format";
import { money, toNumber } from "@/money/Money";

/**
 * The twelve-month net worth trend. Recharts handles the area chart; the drift
 * bars and ladder are hand-built because they are not standard chart types
 * (DESIGN.md §5).
 *
 * Chart text takes its colour from theme tokens so it reads in both themes.
 */
export function TrendChart({ points }: { points: readonly TrendPoint[] }) {
  if (points.length < 2) return null;

  const data = points.map((point) => ({
    date: point.date,
    label: new Date(point.date).toLocaleDateString("en-IN", { month: "short" }),
    value: toNumber(point.value),
  }));

  const first = data[0];
  const last = data[data.length - 1];

  return (
    <figure
      className="w-full h-[210px]"
      role="img"
      aria-label={`Net worth over twelve months, from ${formatMoney(
        money(first.value.toFixed(2)),
        { compact: true },
      )} in ${first.label} to ${formatMoney(money(last.value.toFixed(2)), {
        compact: true,
      })} now.`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--cat-savings)" stopOpacity={0.32} />
              <stop offset="100%" stopColor="var(--cat-savings)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border-soft)" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            interval="preserveStartEnd"
            minTickGap={18}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={54}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            tickFormatter={(value: number) => formatMoney(money(value.toFixed(2)), { compact: true })}
          />
          <Tooltip
            cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
            contentStyle={{
              background: "var(--popover)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            labelStyle={{ color: "var(--muted-foreground)", fontSize: 11 }}
            formatter={(value) => [formatMoney(money(Number(value).toFixed(2))), "Net worth"]}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--cat-savings)"
            strokeWidth={1.75}
            fill="url(#trendFill)"
            // The endpoint is emphasised; the intermediate points are not.
            dot={false}
            activeDot={{ r: 3, fill: "var(--cat-savings)" }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </figure>
  );
}
