import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { ImportsFilter } from "../types/data";

/** Global imports list slice (`folder: "imports"`, includes `notes/imports/`). */
export function useImports() {
  const slice = useDataStore((state) => state.imports);
  const loadImports = useDataStore((state) => state.loadImports);
  const loadMoreImports = useDataStore((state) => state.loadMoreImports);
  const refreshImports = useDataStore((state) => state.refreshImports);
  const deleteContent = useDataStore((state) => state.deleteContent);
  const undoDelete = useDataStore((state) => state.undoDelete);
  const setFavorite = useDataStore((state) => state.setFavorite);
  const saveContent = useDataStore((state) => state.saveContent);

  const load = useCallback((params?: Partial<ImportsFilter>) => loadImports(params), [loadImports]);
  const loadMore = useCallback(() => loadMoreImports(), [loadMoreImports]);
  const refresh = useCallback(() => refreshImports(), [refreshImports]);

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
    loadImports,
    loadMore,
    loadMoreImports,
    refresh,
    refreshImports,
    deleteContent,
    undoDelete,
    setFavorite,
    saveContent,
  };
}
