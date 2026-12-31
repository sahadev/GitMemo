import { useCallback, useEffect, useRef, useState } from "react";
import { useAutoLoadMore } from "./useAutoLoadMore";

export interface PagedResult<T> {
  items: T[];
  hasMore: boolean;
  total?: number;
}

export interface UsePagedListOptions<T> {
  /** Load one page from the logic layer. Use `offset` and `limit`. */
  loadPage: (offset: number, limit: number) => Promise<PagedResult<T>>;
  pageSize?: number;
  /** Hard cap for rows kept in memory. */
  maxItems?: number;
  /** Attach an IntersectionObserver to `sentinelRef` for auto-loading. Default true. */
  autoLoad?: boolean;
  /** Change this key to trigger a fresh first page (e.g. filters or query). */
  reloadKey?: unknown;
}

/**
 * Generic paginated list state: first-page loading, load-more, stale-response protection,
 * errors and an optional auto-load sentinel. `loadPage` is read through a ref so inline
 * callbacks don't cause reload loops; change `reloadKey` (or call `refresh`) to reload.
 */
export function usePagedList<T>({
  loadPage,
  pageSize = 20,
  maxItems = 1000,
  autoLoad = true,
  reloadKey,
}: UsePagedListOptions<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const itemsRef = useRef<T[]>([]);
  const hasMoreRef = useRef(false);
  const loadPageRef = useRef(loadPage);
  const generationRef = useRef(0);
  const requestSeqRef = useRef(0);
  const inFlightMoreRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    loadPageRef.current = loadPage;
  }, [loadPage]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const load = useCallback(
    (reset = true): Promise<void> => {
      if (!reset) {
        if (inFlightMoreRef.current) return inFlightMoreRef.current;
        if (!hasMoreRef.current) return Promise.resolve();
      }

      const generation = reset ? ++generationRef.current : generationRef.current;
      const requestId = ++requestSeqRef.current;
      const offset = reset ? 0 : itemsRef.current.length;

      if (reset) {
        inFlightMoreRef.current = null;
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
        setError(null);
      }

      let task: Promise<void> | null = null;
      task = (async () => {
        try {
          const page = await loadPageRef.current(offset, pageSize);
          if (generation !== generationRef.current || requestId !== requestSeqRef.current) return;
          const pageItems = Array.isArray(page?.items) ? page.items : [];
          setItems((previous) => {
            const merged = (reset ? pageItems : [...previous, ...pageItems]).slice(0, maxItems);
            itemsRef.current = merged;
            return merged;
          });
          const nextHasMore = Boolean(page?.hasMore);
          hasMoreRef.current = nextHasMore;
          setHasMore(nextHasMore);
          setTotal(typeof page?.total === "number" ? page.total : itemsRef.current.length);
        } catch (cause) {
          if (generation === generationRef.current && requestId === requestSeqRef.current) {
            setError(cause instanceof Error ? cause.message : String(cause));
          }
        } finally {
          if (generation === generationRef.current && requestId === requestSeqRef.current) {
            if (reset) setLoading(false);
            else setLoadingMore(false);
            if (inFlightMoreRef.current === task) inFlightMoreRef.current = null;
          }
        }
      })();

      if (!reset && task) inFlightMoreRef.current = task;
      return task ?? Promise.resolve();
    },
    [maxItems, pageSize],
  );

  useEffect(() => {
    void load(true);
  }, [load, reloadKey]);

  const { sentinelRef, loadMore } = useAutoLoadMore({
    hasMore: autoLoad && hasMore,
    loading,
    loadingMore,
    onLoadMore: () => load(false),
  });

  const refresh = useCallback(() => load(true), [load]);

  return {
    items,
    setItems,
    loading,
    loadingMore,
    hasMore,
    total,
    error,
    setError,
    refresh,
    loadMore,
    sentinelRef,
  };
}
