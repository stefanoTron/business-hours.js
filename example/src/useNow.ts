import { useEffect, useState } from "react";

/**
 * The current instant, brought up to date every `interval` milliseconds.
 *
 * One interval for the whole page: every answer is computed from the same
 * instant, so the clocks and the sign can never disagree.
 */
export function useNow(interval = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
