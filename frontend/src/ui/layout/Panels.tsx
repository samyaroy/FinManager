import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Badge } from "@/ui/primitives/Badge";
import { Card, CardContent, CardHeader } from "@/ui/primitives/Card";
import type { NotePanel, Observation } from "@/domain/categories/types";

/**
 * Observations are computed from the rows, never written by hand
 * (PRODUCT.md §7): each is a badge, a headline and one sentence with the number
 * in it.
 */
export function ObservationList({ observations }: { observations: readonly Observation[] }) {
  if (observations.length === 0) {
    return (
      <p className="px-4 py-4 text-[12px] text-muted-foreground">
        Nothing stands out in these rows.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border-soft">
      {observations.map((observation) => (
        <li key={observation.headline} className="px-4 py-3 flex flex-col gap-1">
          <Badge variant={observation.tone === "attention" ? "brass" : "secondary"} className="self-start">
            {observation.badge}
          </Badge>
          <p className="text-[12.5px] font-medium leading-snug">{observation.headline}</p>
          <p className="text-[11.5px] text-muted-foreground leading-relaxed">
            {observation.detail}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** The notes panel: conventions and caveats stated in the UI, not in a footnote. */
export function NotesCard({ panel, className }: { panel: NotePanel; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader title={panel.title} />
      <ul className="divide-y divide-border-soft">
        {panel.notes.map((note) => (
          <li key={note.heading} className="px-4 py-3">
            <p className="text-[12.5px] font-medium">{note.heading}</p>
            <p className="text-[11.5px] text-muted-foreground leading-relaxed mt-0.5">
              {note.body}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The two-column row: primary 1.55fr, notes 1fr, collapsing below `lg`. */
export function SplitRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid lg:grid-cols-[1.55fr_1fr] gap-4 items-start", className)}>
      {children}
    </div>
  );
}

export function PageHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
      <h1 className="font-display font-bold text-2xl tracking-tight">{title}</h1>
      {subtitle && <p className="text-[12px] text-muted-foreground pb-1">{subtitle}</p>}
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

/** The disclaimers the product carries, rendered rather than filed away. */
export function Disclaimer({ children }: { children: ReactNode }) {
  return (
    <Card className="bg-secondary/40">
      <CardContent className="text-[11.5px] text-muted-foreground leading-relaxed py-3">
        {children}
      </CardContent>
    </Card>
  );
}
