import { useState } from "react";

/**
 * A stable "now" for the life of a mount.
 *
 * Several views compute days-to-maturity or days-since during render. Calling
 * `Date.now()` inline makes those renders non-deterministic — two renders in the
 * same tick can disagree, and the React Compiler cannot memoize around it. This
 * pins the clock once per mount instead.
 */
export function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}
