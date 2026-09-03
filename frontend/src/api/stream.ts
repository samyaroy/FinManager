/**
 * Live price subscription.
 *
 * Crypto is the only genuinely live source (README, "Market data"), so this is
 * deliberately narrow: it pushes quote updates into the React Query cache rather
 * than into component state, so a price that arrives while you are on the
 * Brokers page is already current when you navigate to Holdings.
 *
 * With fixtures in play there is no server to subscribe to, so the hook is inert
 * and the pulse mark simply reflects the fixture's own timestamps.
 */

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { USING_FIXTURES } from "./client";
import { queryKeys } from "./queryKeys";
import type { HoldingDTO } from "./schema";

type QuoteEvent = {
  instrumentUid: string;
  price: string;
  currency: "INR" | "USD" | "AED";
  asOf: string;
};

const STREAM_PATH = "/v1/stream/prices";

export function useLivePrices(enabled = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || USING_FIXTURES) return;

    const source = new EventSource(`${import.meta.env.VITE_API_URL}${STREAM_PATH}`, {
      withCredentials: true,
    });

    source.addEventListener("quote", (event) => {
      const quote = JSON.parse((event as MessageEvent).data) as QuoteEvent;

      // Patch every cached holdings list in place. Refetching on each tick would
      // put the whole table through a loading state several times a minute.
      queryClient.setQueriesData<HoldingDTO[]>(
        { queryKey: queryKeys.holdings.all },
        (previous) =>
          previous?.map((holding) =>
            holding.instrument.uid === quote.instrumentUid
              ? {
                  ...holding,
                  price: {
                    ...holding.price,
                    price: { amount: quote.price, currency: quote.currency },
                    asOf: quote.asOf,
                  },
                }
              : holding,
          ),
      );
    });

    // A dropped stream must not leave stale numbers looking live: fall back to
    // polling so `asOf` keeps advancing, and let the freshness mark do its job.
    source.addEventListener("error", () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.providers.health });
    });

    return () => source.close();
  }, [enabled, queryClient]);
}
