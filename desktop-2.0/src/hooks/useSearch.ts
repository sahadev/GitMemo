import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { SearchTypeFilter } from "../types/data";

/**
 * Session search slice. No auto-fetch: the page calls `searchContent(query, type)`
 * (debounced) and `clearSearch()` on unmount/reset. Pagination via `loadMoreSearch`.
 */
export function useSearch() {
  const slice = useDataStore((state) => state.search);
  const searchContent = useDataStore((state) => state.searchContent);
  const loadMoreSearch = useDataStore((state) => state.loadMoreSearch);
  const clearSearch = useDataStore((state) => state.clearSearch);

  const loadMore = useCallback(() => loadMoreSearch(), [loadMoreSearch]);
  const refresh = useCallback(
    () => searchContent(slice.query, slice.type),
    [searchContent, slice.query, slice.type],
  );
  const search = useCallback(
    (query: string, type?: SearchTypeFilter) => searchContent(query, type),
    [searchContent],
  );

  return {
    query: slice.query,
    type: slice.type,
    items: slice.items,
    total: slice.total,
    hasMore: slice.hasMore,
    status: slice.status,
    loading: slice.status === "loading",
    loadingMore: slice.loadingMore,
    error: slice.error,
    loadedAt: slice.loadedAt,
    search,
    searchContent,
    loadMore,
    loadMoreSearch,
    refresh,
    clearSearch,
  };
}
