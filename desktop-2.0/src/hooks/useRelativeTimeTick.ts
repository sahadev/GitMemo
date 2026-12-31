import { useEffect, useState } from "react";

/**
 * Periodically bump a counter so relative time labels ("5 min ago") re-render.
 * Returns the tick count; depends only on `intervalMs`.
 */
export function useRelativeTimeTick(intervalMs = 30_000): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return tick;
}
