import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { ConversationsFilter } from "../types/data";

/** Global conversations list slice (`folder: "conversations"`). */
export function useConversations() {
  const slice = useDataStore((state) => state.conversations);
  const loadConversations = useDataStore((state) => state.loadConversations);
  const loadMoreConversations = useDataStore((state) => state.loadMoreConversations);
  const refreshConversations = useDataStore((state) => state.refreshConversations);
  const captureConversationsNow = useDataStore((state) => state.captureConversationsNow);
  const deleteContent = useDataStore((state) => state.deleteContent);
  const undoDelete = useDataStore((state) => state.undoDelete);
  const setFavorite = useDataStore((state) => state.setFavorite);
  const saveContent = useDataStore((state) => state.saveContent);

  const load = useCallback(
    (params?: Partial<ConversationsFilter>) => loadConversations(params),
    [loadConversations],
  );
  const loadMore = useCallback(() => loadMoreConversations(), [loadMoreConversations]);
  const refresh = useCallback(() => refreshConversations(), [refreshConversations]);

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
    loadConversations,
    loadMore,
    loadMoreConversations,
    refresh,
    refreshConversations,
    captureConversationsNow,
    deleteContent,
    undoDelete,
    setFavorite,
    saveContent,
  };
}
