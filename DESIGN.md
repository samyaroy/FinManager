# Super Money — Design System

shadcn/ui (new-york) · Tailwind v4 · React 18 · TypeScript
This document is sufficient to rebuild the UI from scratch.

---

## 1. Design intent

A financial instrument panel, not a fintech landing page. The subject is an Indian household balance sheet that mixes passbook-era instruments — PPF, MIS, RD, SGB, IFSC codes, folio numbers — with modern brokerage and crypto. The visual language comes from that world: ledger ink, brass, tabular figures, dense tables that reward scanning.

Three commitments the design has to keep:

1. **Freshness is part of the data.** Every price shows its age and source. A stale number that looks live is worse than a missing one, because you'll act on it.
2. **Live, derived and manual are visually distinct.** A pulsing dot, a date stamp, a pencil. Dubai holdings and savings balances are hand-typed and must never masquerade as live.
3. **Never encode gain/loss by colour alone.** Always a sign and an arrow too, so it survives colour-blindness, greyscale and a bad projector.

**The single accent is brass.** It marks target weights, attention items and focus rings. Green and red are semantic only — gain and loss — and are never used as accent. Nothing else is coloured except category identity swatches.

---

## 2. shadcn setup

```bash
npm create vite@latest supermoney-web -- --template react-ts
cd supermoney-web
npm i tailwindcss @tailwindcss/vite
npx shadcn@latest init
```

At the prompts choose **new-york** style, **neutral** base colour, CSS variables **yes**. Tailwind v4 needs no `tailwind.config.ts` — leave `tailwind.config` blank in `components.json`.

```jsonc
// components.json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "src/styles/global.css",
    "baseColor": "neutral",
    "cssVariables": true,
    "prefix": ""
  },
  "aliases": {
    "components": "@/ui",
    "ui": "@/ui/primitives",
    "utils": "@/lib/cn",
    "lib": "@/lib",
    "hooks": "@/hooks"
  },
  "iconLibrary": "lucide"
}
```

### Components to add

```bash
npx shadcn@latest add table card tabs badge button separator scroll-area \
  dialog sheet select input label form tooltip popover dropdown-menu \
  toggle-group progress skeleton sonner calendar command chart
```

`toggle-group` is the Net worth / Income mode switch. `sheet` is the mobile rail. `command` is the instrument autocomplete. `chart` (shadcn's Recharts wrapper) covers the area and line charts; the drift bars and maturity ladder are hand-built because they aren't standard chart types.

---

## 3. Tokens

Everything below goes in `src/styles/global.css`. Colours are OKLCH, matching shadcn's current default.

```css
@import "tailwindcss";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

/* ---------- LIGHT ---------- */
:root {
  --radius: 0.625rem;

  --background:            oklch(0.9580 0.0051 145.54);  /* #EFF2EF paper */
  --foreground:            oklch(0.2238 0.0164 168.32);  /* #141E1A ink   */
  --card:                  oklch(1.0000 0.0000 89.88);
  --card-foreground:       oklch(0.2238 0.0164 168.32);
  --popover:               oklch(1.0000 0.0000 89.88);
  --popover-foreground:    oklch(0.2238 0.0164 168.32);

  --primary:               oklch(0.5429 0.0964 83.84);   /* #8A6A22 brass */
  --primary-foreground:    oklch(0.9800 0.0150 90.00);
  --secondary:             oklch(0.9768 0.0045 134.85);  /* #F6F8F5       */
  --secondary-foreground:  oklch(0.4081 0.0225 170.38);
  --muted:                 oklch(0.9768 0.0045 134.85);
  --muted-foreground:      oklch(0.5567 0.0235 160.94);  /* #68786F       */
  --accent:                oklch(0.9260 0.0360 89.45);   /* #F0E6CC       */
  --accent-foreground:     oklch(0.5429 0.0964 83.84);

  --destructive:           oklch(0.5355 0.1405 30.46);   /* #B04738       */
  --border:                oklch(0.9065 0.0103 145.49);  /* #DCE2DC       */
  --border-soft:           oklch(0.9376 0.0096 140.52);  /* #E7ECE6       */
  --input:                 oklch(0.9065 0.0103 145.49);
  --ring:                  oklch(0.5429 0.0964 83.84);

  /* app semantics — not part of shadcn's set */
  --ink-2:                 oklch(0.4081 0.0225 170.38);
  --gain:                  oklch(0.5313 0.0938 163.63);
  --gain-muted:            oklch(0.9400 0.0216 163.05);
  --loss:                  oklch(0.5355 0.1405 30.46);
  --loss-muted:            oklch(0.9317 0.0238 30.49);
  --brass-line:            oklch(0.8243 0.0790 90.44);

  /* category identity — one per rail entry, never reused as accent */
  --cat-savings:    oklch(0.5478 0.0574 168.84);
  --cat-deposits:   oklch(0.5023 0.0564 224.33);
  --cat-bonds:      oklch(0.7324 0.1043 82.23);
  --cat-ppf:        oklch(0.6223 0.0902 294.34);
  --cat-mf:         oklch(0.6683 0.0715 53.69);
  --cat-equity-in:  oklch(0.5848 0.1011 138.65);
  --cat-equity-us:  oklch(0.6481 0.0711 247.02);
  --cat-equity-ae:  oklch(0.6477 0.0752 19.31);
  --cat-crypto:     oklch(0.6852 0.1076 64.30);
  --cat-other:      oklch(0.6269 0.0185 168.14);
  --cat-vehicle:    oklch(0.5900 0.0515 83.67);
  --cat-liability:  oklch(0.5355 0.1405 30.46);

  --chart-1: var(--cat-savings);
  --chart-2: var(--cat-deposits);
  --chart-3: var(--cat-bonds);
  --chart-4: var(--cat-ppf);
  --chart-5: var(--cat-mf);
}

/* ---------- DARK ---------- */
.dark {
  --background:            oklch(0.1819 0.0136 169.70);  /* #0C1411 */
  --foreground:            oklch(0.9442 0.0075 151.89);  /* #E9EEEA */
  --card:                  oklch(0.2238 0.0164 168.32);  /* #141E1A */
  --card-foreground:       oklch(0.9442 0.0075 151.89);
  --popover:               oklch(0.2238 0.0164 168.32);
  --popover-foreground:    oklch(0.9442 0.0075 151.89);

  --primary:               oklch(0.7324 0.1043 82.23);   /* #C9A257 */
  --primary-foreground:    oklch(0.1819 0.0136 169.70);
  --secondary:             oklch(0.2555 0.0192 167.33);  /* #1A2621 */
  --secondary-foreground:  oklch(0.8051 0.0173 162.64);
  --muted:                 oklch(0.2555 0.0192 167.33);
  --muted-foreground:      oklch(0.6558 0.0253 161.37);  /* #84968C */
  --accent:                oklch(0.2630 0.0243 85.94);   /* #2A2417 */
  --accent-foreground:     oklch(0.7324 0.1043 82.23);

  --destructive:           oklch(0.6627 0.1350 30.58);   /* #D9705F */
  --border:                oklch(0.3074 0.0196 169.53);  /* #26332E */
  --border-soft:           oklch(0.2793 0.0200 169.26);  /* #1F2C27 */
  --input:                 oklch(0.3074 0.0196 169.53);
  --ring:                  oklch(0.7324 0.1043 82.23);

  --ink-2:                 oklch(0.8051 0.0173 162.64);
  --gain:                  oklch(0.6688 0.1044 163.54);  /* #4FA983 */
  --gain-muted:            oklch(0.2609 0.0315 160.20);
  --loss:                  oklch(0.6627 0.1350 30.58);
  --loss-muted:            oklch(0.2367 0.0294 26.47);
  --brass-line:            oklch(0.4234 0.0620 88.27);
}

/* ---------- expose to Tailwind ---------- */
@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-border-soft: var(--border-soft);
  --color-input: var(--input);
  --color-ring: var(--ring);

  --color-ink-2: var(--ink-2);
  --color-gain: var(--gain);
  --color-gain-muted: var(--gain-muted);
  --color-loss: var(--loss);
  --color-loss-muted: var(--loss-muted);
  --color-brass-line: var(--brass-line);

  --font-display: "Archivo", ui-sans-serif, system-ui, sans-serif;
  --font-sans: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace;

  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
}

@layer base {
  * { @apply border-border outline-ring/50; }
  body { @apply bg-background text-foreground font-sans text-sm; }
  h1, h2, h3 { @apply font-display tracking-tight text-balance; }
}
```

---

## 4. Typography

```html
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
```

Three faces, three jobs. Archivo is an institutional grotesque — it carries headings and the big net-worth figure. IBM Plex Sans handles all UI text. IBM Plex Mono handles **every number**, always with `tabular-nums`, so columns of rupees line up on the decimal.

| Role | Class | Notes |
|---|---|---|
| Hero figure | `font-display font-bold text-[clamp(2.1rem,4.6vw,3.1rem)] tracking-[-0.035em] tabular-nums` | Net worth, category value |
| Page heading | `font-display font-bold text-2xl tracking-tight` | |
| Card heading | `font-sans font-semibold text-sm` | Not display — cards are dense, not editorial |
| Body | `text-[13px] leading-relaxed` | |
| Table cell | `font-mono text-[12.5px] tabular-nums` | Numbers only; first column is `font-sans` |
| Eyebrow label | `text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground` | Stat tile labels, section headers |
| Micro / caption | `text-[11.5px] text-muted-foreground` | |

---

## 5. shadcn component mapping

| UI element | shadcn base | Customisation |
|---|---|---|
| Mode switch (Net worth / Income) | `ToggleGroup type="single"` | Brass fill on selected, 1px brass border, `rounded-lg` container |
| Tab strip | `Tabs` + `TabsList` | `TabsList` gets `bg-secondary border border-border-soft p-[3px]`; active trigger gets `bg-card shadow-sm` |
| Left rail item | `Button variant="ghost"` | 7px colour swatch, label, right-aligned mono amount; active = `bg-accent text-accent-foreground` |
| Every panel | `Card` + `CardHeader` + `CardContent` | Header is title + muted subtitle inline, not stacked |
| All data tables | `Table` | Wrapped in `ScrollArea` with `overflow-x-auto`; `TableHead` gets `bg-secondary` and uppercase eyebrow styling |
| Status chip | `Badge variant="outline"` | Colour set per state via `style={{ color, borderColor }}` |
| Origin tag (auto / manual) | `Badge` | `auto` uses accent, `manual` uses secondary |
| ISIN cell | `Badge variant="secondary"` | `font-mono text-[10.5px]`; unresolved renders as `Button variant="outline" size="sm"` reading "resolve" |
| Target progress | `Progress` | Plus an absolutely positioned brass tick for the target mark |
| Blur / theme toggles | `Button variant="outline" size="sm"` | Blur active = `bg-accent text-accent-foreground` |
| Log income, Add policy | `Dialog` + `Form` (`react-hook-form` + `zod`) | |
| Mobile rail | `Sheet side="left"` | Below `lg`, the rail collapses into a sheet |
| Instrument autocomplete | `Command` inside `Popover` | Searches by name, ticker or ISIN |
| Toasts | `sonner` | "Balances recorded", "Prices refreshed" |
| Area / line charts | `chart` (Recharts) | Net worth trend, balance history |
| Drift bars, ladder, sparkline | **hand-built SVG** | Not standard chart types; see §6 |

---

## 6. Custom components

These carry the app's identity and don't exist in shadcn. Build them first.

### `ui/money/Amount.tsx`

Accepts `Money` — never `number`. This is what stops float arithmetic reaching the screen.

```tsx
import { cn } from "@/lib/cn";
import { formatINR, type Money } from "@/money/format";

export function Amount({
  value, compact = false, className, blurable = true,
}: { value: Money; compact?: boolean; className?: string; blurable?: boolean }) {
  return (
    <span
      data-blurable={blurable || undefined}
      className={cn("font-mono tabular-nums tracking-[-0.02em]", className)}
    >
      {formatINR(value, { compact })}
    </span>
  );
}
```

### `ui/money/Delta.tsx`

Sign, arrow **and** colour. Never colour alone.

```tsx
export function Delta({ value, pct, className }: { value: Money; pct?: number; className?: string }) {
  const positive = !isNegative(value);
  return (
    <span className={cn(
      "font-mono tabular-nums inline-flex items-center gap-1",
      positive ? "text-gain" : "text-loss", className,
    )}>
      <span aria-hidden>{positive ? "▲" : "▼"}</span>
      {positive ? "+" : "−"}{formatINR(abs(value))}
      {pct !== undefined && <span className="opacity-65">{positive ? "+" : "−"}{Math.abs(pct).toFixed(1)}%</span>}
      <span className="sr-only">{positive ? "up" : "down"}</span>
    </span>
  );
}
```

### `ui/money/FreshnessMark.tsx`

Four sources, four marks. This is the component that keeps promise #2.

```tsx
const MARK = {
  LIVE:    "size-1.5 rounded-full bg-gain animate-pulse-soft",
  DELAYED: "size-1.5 rounded-full bg-primary",
  EOD:     "size-1.5 rounded-full bg-primary opacity-70",
  DERIVED: "size-1.5 rounded-full bg-muted-foreground",
  MANUAL:  "size-1.5 rounded-[1px] bg-muted-foreground",   // square = hand-typed
} as const;

export function FreshnessMark({ source, asOf }: { source: SourceKind; asOf: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild><i className={cn("inline-block shrink-0", MARK[source])} /></TooltipTrigger>
      <TooltipContent>{LABEL[source]} · {relativeTime(asOf)}</TooltipContent>
    </Tooltip>
  );
}
```

`animate-pulse-soft` respects `prefers-reduced-motion`:

```css
@media (prefers-reduced-motion: reduce) { .animate-pulse-soft { animation: none; } }
```

### `ui/charts/DriftBars.tsx`

The chart that replaced two donuts. One row per category: a filled bar for actual weight, a brass tick for target, a signed drift chip. Sorted by absolute drift.

**Encode drift magnitude, not direction.** Over-target is not "good" and under is not "bad" — colouring them green and red conflates drift with performance. Chips: ≥1.5pp = brass outline, ≥0.5pp = neutral, below = quiet.

```tsx
const SCALE_MAX = 50; // % axis ceiling — fixed, so bars are comparable across renders

export function DriftBars({ rows }: { rows: AllocationRow[] }) {
  return (
    <div className="divide-y divide-border-soft">
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[112px_1fr_88px] items-center gap-3 py-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <i className="size-[7px] rounded-[2px] shrink-0" style={{ background: `var(--cat-${r.key})` }} />
            <span className="truncate text-xs text-ink-2">{r.label}</span>
          </div>
          <div className="relative h-[19px] rounded bg-secondary border border-border-soft">
            <div className="absolute inset-y-px left-px rounded-[3px] opacity-90"
                 style={{ width: `calc(${Math.min(r.actualPct / SCALE_MAX * 100, 100)}% - 2px)`,
                          background: `var(--cat-${r.key})` }} />
            <div className="absolute -top-[3px] -bottom-[3px] w-0.5 rounded bg-primary"
                 style={{ left: `${r.targetPct / SCALE_MAX * 100}%` }} />
          </div>
          <div className="flex items-center justify-end gap-2 font-mono text-[11.5px] tabular-nums">
            <span>{r.actualPct.toFixed(1)}%</span>
            <DriftChip pp={r.actualPct - r.targetPct} />
          </div>
        </div>
      ))}
    </div>
  );
}
```

### `ui/charts/Sparkline.tsx`

Fixed 116×26 for table cells. Area fill at 14% opacity, 1.5px stroke, emphasised endpoint dot. Colour comes from the row's category token.

### `ui/primitives/StatTile.tsx`

A row of 4–5 tiles, joined by 1px gaps over a border-coloured background so they read as one object rather than five cards.

```tsx
<div className="grid grid-cols-[repeat(auto-fit,minmax(148px,1fr))] gap-px
                bg-border-soft border border-border rounded-lg overflow-hidden">
  {tiles.map(t => (
    <div key={t.label} className="bg-card px-4 py-3.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{t.label}</div>
      <div className="font-mono text-[19px] tabular-nums mt-1 tracking-[-0.02em]">{t.value}</div>
      <div className="text-[11px] text-muted-foreground mt-0.5">{t.sub}</div>
    </div>
  ))}
</div>
```

### `ui/layout/PrivacyProvider`

Blur is one class on `<body>` plus a data attribute on every sensitive value:

```css
body[data-blur="on"] [data-blurable] { filter: blur(7px); user-select: none; }
```

`Amount` sets `data-blurable` by default. Salary and income entries set it always, and Income mode defaults the blur **on**.

---

## 7. Layout

```
┌─────────────┬────────────────────────────────────────────────┐
│  Rail       │  Header: [Mode switch] [Tab strip] ··· [Blur] [Theme]
│  212px      ├────────────────────────────────────────────────┤
│  sticky     │  Freshness bar                                 │
│  h-screen   │  Hero card                                     │
│             │  Stat tiles                                    │
│             │  ┌──────────────────┬──────────────────┐       │
│             │  │ primary (1.55fr) │ notes (1fr)      │       │
│             │  └──────────────────┴──────────────────┘       │
│             │  Full-width table card                         │
└─────────────┴────────────────────────────────────────────────┘
```

- App grid: `grid grid-cols-[212px_1fr] min-h-screen`; below `lg` it becomes one column and the rail moves into a `Sheet`.
- Content: `max-w-[1240px] px-6 pt-6 pb-16`.
- Two-column rows: `grid grid-cols-[1.55fr_1fr] gap-4 items-start`, collapsing to one column below `lg`.
- **Spacing comes from `gap`, never per-element margins.** Sibling groups are flex or grid.
- Every table lives inside `overflow-x-auto`. The page body never scrolls sideways.

### Not everything is a card

Border, fill, radius and shadow each say "separate object". Spend them by role: the hero gets the shadow, tables get a border, stat tiles share one container. One radius and one shadow stamped on every block flattens the hierarchy.

---

## 8. Data display rules

1. **Indian grouping.** `Intl.NumberFormat("en-IN")` → `₹19,96,075`. Never hand-roll. Compact: `₹19.96L`, `₹1.2Cr`.
2. **Tabular numerals everywhere digits align.** `font-variant-numeric: tabular-nums`.
3. **Native currency on hover, INR as the primary figure.** US and Dubai rows show `$196.40` muted next to the INR value.
4. **Financial year is Apr–Mar** in every tax and annual view. Calendar year appears only in Schedule FA, and must be labelled as such wherever it shows.
5. **Freshness on every market number.** No exceptions — a bare figure implies live.
6. **Sensitive values carry `data-blurable`.**
7. **Empty is not zero.** `—` for "no value recorded", `₹0` only when the value is genuinely zero.

---

## 9. Charts

One scale places marks, ticks and labels. Chart text takes its colour from theme tokens so it reads in both themes. In SVG, leave room in the `viewBox` for the outermost labels and give every drawn shape an explicit fill.

| Chart | Where | Build |
|---|---|---|
| Drift bars | Overview, category header | Hand SVG/CSS |
| Net worth trend | Overview hero | shadcn `chart` (Recharts `AreaChart`) |
| Balance history | Balances | Hand SVG stacked band — two bands (dominant account vs the rest), not nine slivers |
| Sparkline | Balances table | Hand SVG |
| Maturity ladder | Calendar | Hand SVG/CSS, bar length = time to maturity |
| Spread bars | Category detail | Reuse `DriftBars` without the target tick |
| Depreciation slab | Assets | Reuse spread bars, active band highlighted |

**Bar labels:** inside the bar when it exceeds ~58% of the track, outside otherwise. Clipped label text is a bug.

**Axis ticks sit at their true positions.** A time axis spanning 145 months puts 2028 at 11%, not at an evenly spaced quarter. `justify-content: space-between` on a non-linear axis is wrong.

---

## 10. Motion, states, accessibility

- Motion is functional only: the live-price pulse, tab transitions, dialog enter. No scroll-triggered reveals — everything meant to be read is visible on load.
- All animation behind `prefers-reduced-motion`.
- Focus: `outline-2 outline-ring outline-offset-2`, always visible.
- Every colour-coded state carries a text or shape cue as well.
- Tables get `<caption class="sr-only">`; charts get `role="img"` and an `aria-label` naming the trend and endpoints.
- Loading: `Skeleton` matching final row height, so nothing reflows.
- Error: what failed, when it last succeeded, and a retry — never a bare spinner. "NSE prices last updated 40 min ago" beats a silent stale number.

---

## 11. Do not

- Don't put a hex literal in a component. Colour comes from tokens, charts included.
- Don't colour gain/loss without a sign and arrow.
- Don't render a market price without a freshness mark.
- Don't use green/red for allocation drift — it isn't performance.
- Don't give a car an allocation drift bar. The type system should prevent it (see `FRONTEND_STRUCTURE.md` §`allocation`).
- Don't use emoji as section markers.
- Don't add a second accent colour. Brass is the whole budget.
