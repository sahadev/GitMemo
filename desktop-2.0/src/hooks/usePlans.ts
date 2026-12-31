import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { PlansFilter } from "../types/data";

/**
 * Global plans list slice (`folder: "plans"`). Plans are read-only documents;
 * editing is rejected by the backend, so only favorite/delete mutations are exposed.
 */
export function usePlans() {
  const slice = useDataStore((state) => state.plans);
  const loadPlans = useDataStore((state) => state.loadPlans);
  const loadMorePlans = useDataStore((state) => state.loadMorePlans);
  const refreshPlans = useDataStore((state) => state.refreshPlans);
  const deleteContent = useDataStore((state) => state.deleteContent);
  const undoDelete = useDataStore((state) => state.undoDelete);
  const setFavorite = useDataStore((state) => state.setFavorite);

  const load = useCallback((params?: Partial<PlansFilter>) => loadPlans(params), [loadPlans]);
  const loadMore = useCallback(() => loadMorePlans(), [loadMorePlans]);
  const refresh = useCallback(() => refreshPlans(), [refreshPlans]);

  return {
    items: slice.items,
    total: slice.total,
    hasMore: slice.hasMore,
    filter: slice.filter,
    ...slice.filter,
    status: slice.status,
    loading: slice.status === "loading",
    loadingMore: slice.loadingMore,
    error: slice.error,
    loadedAt: slice.loadedAt,
    load,
    loadPlans,
    loadMore,
    loadMorePlans,
    refresh,
    refreshPlans,
    deleteContent,
    undoDelete,
    setFavorite,
  };
}
