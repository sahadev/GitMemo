import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { ClipsFilter } from "../types/data";

/** Global clips list slice (`folder: "clips"`, text/image filter + pagination). */
export function useClips() {
  const slice = useDataStore((state) => state.clips);
  const loadClips = useDataStore((state) => state.loadClips);
  const loadMoreClips = useDataStore((state) => state.loadMoreClips);
  const refreshClips = useDataStore((state) => state.refreshClips);
  const saveClipsAsNote = useDataStore((state) => state.saveClipsAsNote);
  const deleteContent = useDataStore((state) => state.deleteContent);
  const deleteClips = useDataStore((state) => state.deleteClips);
  const undoDelete = useDataStore((state) => state.undoDelete);
  const setFavorite = useDataStore((state) => state.setFavorite);
  const saveContent = useDataStore((state) => state.saveContent);

  const load = useCallback((params?: Partial<ClipsFilter>) => loadClips(params), [loadClips]);
  const loadMore = useCallback(() => loadMoreClips(), [loadMoreClips]);
  const refresh = useCallback(() => refreshClips(), [refreshClips]);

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
    loadClips,
    loadMore,
    loadMoreClips,
    refresh,
    refreshClips,
    saveClipsAsNote,
    deleteContent,
    deleteClips,
    undoDelete,
    setFavorite,
    saveContent,
  };
}
