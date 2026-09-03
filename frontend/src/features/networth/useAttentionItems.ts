import { useMemo } from "react";
import { useAttentionItems as useAttentionQuery } from "@/api/queries/networth";
import type { AttentionDTO } from "@/api/schema";

/**
 * Ordering for the "Needs attention" rail: things with a deadline first, then
 * things that are merely wrong, then the allocation gap, which is never urgent.
 */
const PRIORITY: Record<AttentionDTO["kind"], number> = {
  below_floor: 0,
  maturing: 1,
  utilisation: 2,
  ppf_window: 3,
  dormant: 4,
  allocation_gap: 5,
};

export function useAttentionItems() {
  const query = useAttentionQuery();

  const items = useMemo(
    () => [...(query.data ?? [])].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind]),
    [query.data],
  );

  return { ...query, items };
}
