import { useCallback, useEffect, useRef } from "react";
import { useSearch, type SearchTypeFilter } from "../../hooks";

/**
 * Search slice adapter for the quick overlays (Quick Search / Quick Paste).
 *
 * The search domain has one shared global slice (`useSearch`). Overlays use it
 * directly (no local copy of results) and re-issue their own request whenever
 * another owner (e.g. the mounted Search page) overwrites the slice while the
 * overlay is open. On close the overlay restores the previous query/type so the
 * Search page is not left showing the overlay's results.
 *
 * `requestQuery === null` means "do not search" (Quick Paste command mode).
 */
export function useOverlaySearch(requestQuery: string | null, requestType: SearchTypeFilter = "all") {
  const { items, total, query, type, status, error, searchContent } = useSearch();

  const initialRef = useRef<{ query: string; type: SearchTypeFilter } | null>(null);
  if (initialRef.current === null) {
    initialRef.current = { query, type };
  }
  const lastRequestRef = useRef<string | null>(null);
  const restoreTimerRef = useRef<number | null>(null);

  const normalizedRequest = requestQuery === null ? null : requestQuery.trim();
  const requestKey = normalizedRequest === null ? null : `${normalizedRequest}\u0000${requestType}`;
  const storeKey = `${query.trim()}\u0000${type}`;

  useEffect(() => {
    if (normalizedRequest === null) return;
    const key = `${normalizedRequest}\u0000${requestType}`;
    if (lastRequestRef.current === key) {
      if (status === "loading") return;
      if (storeKey === key && (status === "ready" || status === "error")) return;
    }
    lastRequestRef.current = key;
    void searchContent(normalizedRequest, requestType);
  }, [normalizedRequest, requestType, storeKey, status, searchContent]);

  const retry = useCallback(() => {
    if (normalizedRequest === null) return;
    lastRequestRef.current = `${normalizedRequest}\u0000${requestType}`;
    void searchContent(normalizedRequest, requestType);
  }, [normalizedRequest, requestType, searchContent]);

  const restorePrevious = useCallback(() => {
    const initial = initialRef.current;
    if (!initial) return;
    const initialKey = `${initial.query.trim()}\u0000${initial.type}`;
    if (lastRequestRef.current === initialKey) return;
    lastRequestRef.current = initialKey;
    void searchContent(initial.query, initial.type);
  }, [searchContent]);

  /*
   * If the overlay is closed by its parent (e.g. toggled off with a global shortcut)
   * instead of through its close button, restore the previous search slice on unmount.
   * The timer is cancelled when React StrictMode immediately re-runs the setup effect.
   */
  useEffect(() => {
    if (restoreTimerRef.current !== null) {
      window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
    return () => {
      if (restoreTimerRef.current !== null) window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = window.setTimeout(() => {
        restoreTimerRef.current = null;
        const initial = initialRef.current;
        if (!initial) return;
        const initialKey = `${initial.query.trim()}\u0000${initial.type}`;
        if (lastRequestRef.current === initialKey) return;
        lastRequestRef.current = initialKey;
        void searchContent(initial.query, initial.type);
      }, 0);
    };
  }, [searchContent]);

  const matchesRequest = requestKey !== null && storeKey === requestKey;
  const ready = matchesRequest && status === "ready";
  const pending = requestKey !== null && !(matchesRequest && (status === "ready" || status === "error"));
  const requestError = matchesRequest && status === "error" ? error : null;

  return {
    items,
    total,
    pending,
    ready,
    error: requestError,
    retry,
    restorePrevious,
  };
}
