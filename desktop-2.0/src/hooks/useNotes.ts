import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { NotesFilter } from "../types/data";

/**
 * Global notes list slice (`folder: "notes"`). Never loads by itself: the page
 * calls `loadNotes()` on mount and `refreshNotes()` from a refresh control.
 */
export function useNotes() {
  const slice = useDataStore((state) => state.notes);
  const loadNotes = useDataStore((state) => state.loadNotes);
  const loadMoreNotes = useDataStore((state) => state.loadMoreNotes);
  const refreshNotes = useDataStore((state) => state.refreshNotes);
  const createNote = useDataStore((state) => state.createNote);
  const deleteContent = useDataStore((state) => state.deleteContent);
  const undoDelete = useDataStore((state) => state.undoDelete);
  const setFavorite = useDataStore((state) => state.setFavorite);
  const saveContent = useDataStore((state) => state.saveContent);

  const load = useCallback((params?: Partial<NotesFilter>) => loadNotes(params), [loadNotes]);
  const loadMore = useCallback(() => loadMoreNotes(), [loadMoreNotes]);
  const refresh = useCallback(() => refreshNotes(), [refreshNotes]);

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
    loadNotes,
    loadMore,
    loadMoreNotes,
    refresh,
    refreshNotes,
    createNote,
    deleteContent,
    undoDelete,
    setFavorite,
    saveContent,
  };
}
