import { useCallback, useEffect, useRef } from "react";
import { useDataStore } from "../stores";
import type { PagedQuerySnapshot, PagedResult, QuerySnapshot } from "../types/data";
import { useAutoLoadMore } from "./useAutoLoadMore";

/**
 * Read a single-entity query snapshot from the global data store.
 * Loading is triggered by domain store actions; this hook only subscribes.
 */
export function useQuerySnapshot<T>(key: string): QuerySnapshot<T> | undefined {
  return useDataStore(
    (state) => state.queries[key] as QuerySnapshot<T> | undefined,
  );
}

const EMPTY_PAGED_SNAPSHOT: PagedQuerySnapshot<never> = {
  items: [],
  hasMore: false,
  total: 0,
  status: "idle",
  loadingMore: false,
  error: null,
  loadedAt: null,
};

export interface UsePagedQueryOptions {
  pageSize?: number;
  maxItems?: number;
  /** Default true. When false the first page is not requested automatically. */
  enabled?: boolean;
  /** Default true. Set false to only load pages on explicit `loadMore()` calls. */
  autoLoad?: boolean;
}

/**
 * Derive a paginated list from the global data store.
 *
 * `key` must uniquely describe the query including its filters/sort (e.g.
 * `"notes:manual:sort=updated"`). The loader is stored in a ref; changing the
 * key triggers a fresh first page. Domain hooks wrap this with fixed loaders so
 * components never pass service functions themselves.
 */
export function usePagedQuery<T>(
  key: string,
  loader: (offset: number, limit: number) => Promise<PagedResult<T>>,
  options: UsePagedQueryOptions = {},
) {
  const { pageSize = 20, maxItems = 1000, enabled = true, autoLoad = true } = options;
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const snapshot = useDataStore(
    (state) => state.pagedQueries[key] as PagedQuerySnapshot<T> | undefined,
  );

  const callLoader = useCallback(
    (offset: number, limit: number) => loaderRef.current(offset, limit),
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    const state = useDataStore.getState();
    const existing = state.pagedQueries[key];
    if (existing && existing.status !== "idle") return;
    void state.fetchPagedQuery<T>(key, callLoader, {
      reset: true,
      pageSize,
      maxItems,
    });
  }, [autoLoad, callLoader, enabled, key, maxItems, pageSize]);

  const refresh = useCallback(
    () =>
      useDataStore.getState().fetchPagedQuery<T>(key, callLoader, {
        reset: true,
        force: true,
        pageSize,
        maxItems,
      }),
    [callLoader, key, maxItems, pageSize],
  );

  const loadMore = useCallback(
    () =>
      useDataStore.getState().fetchPagedQuery<T>(key, callLoader, {
        reset: false,
        pageSize,
        maxItems,
      }),
    [callLoader, key, maxItems, pageSize],
  );

  const view = snapshot ?? (EMPTY_PAGED_SNAPSHOT as PagedQuerySnapshot<T>);
  const loading = view.status === "loading";

  const { sentinelRef } = useAutoLoadMore({
    hasMore: autoLoad && view.hasMore && !view.error,
    loading,
    loadingMore: view.loadingMore,
    onLoadMore: () => loadMore(),
  });

  return {
    items: view.items,
    total: view.total,
    hasMore: view.hasMore,
    status: view.status,
    loading,
    loadingMore: view.loadingMore,
    error: view.error,
    loadedAt: view.loadedAt,
    refresh,
    loadMore,
    sentinelRef,
  };
}
