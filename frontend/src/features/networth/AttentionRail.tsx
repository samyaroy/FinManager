import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/ui/primitives/Badge";
import { Card, CardHeader } from "@/ui/primitives/Card";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { useAttentionItems } from "./useAttentionItems";

/**
 * The rail of things a spreadsheet cannot surface (PRODUCT.md §5.1). Each item
 * is a badge, a headline and one sentence with the number in it.
 */
export function AttentionRail() {
  const { items, isLoading } = useAttentionItems();

  return (
    <Card>
      <CardHeader title="Needs attention" subtitle="Derived, not entered" />
      {isLoading ? (
        <div className="p-4 flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : (
        <ul className="divide-y divide-border-soft">
          {items.map((item) => {
            const body = (
              <>
                <Badge
                  variant={item.kind === "allocation_gap" ? "secondary" : "brass"}
                  className="self-start"
                >
                  {item.badge}
                </Badge>
                <p className="text-[12.5px] font-medium leading-snug">{item.headline}</p>
                <p className="text-[11.5px] text-muted-foreground leading-relaxed">
                  {item.detail}
                </p>
              </>
            );

            return (
              <li key={item.id}>
                {item.href ? (
                  <Link
                    to={item.href}
                    className="group flex flex-col gap-1 px-4 py-3 hover:bg-secondary/50 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
                  >
                    {body}
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-primary opacity-0 group-hover:opacity-100 transition-opacity">
                      Open category <ChevronRight className="size-3" />
                    </span>
                  </Link>
                ) : (
                  <div className="flex flex-col gap-1 px-4 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
