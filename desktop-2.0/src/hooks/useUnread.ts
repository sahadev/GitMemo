import { useCallback } from "react";
import { useDataStore } from "../stores";

/**
 * Unread tracking slice: counts per folder + unread relative paths.
 * `markRead(path)` / `markFolderRead(folder)` optimistically clear unread flags
 * in the loaded content slices and reload counts; backend folders are
 * `notes`, `conversations` and `plans`.
 */
export function useUnread() {
  const slice = useDataStore((state) => state.unread);
  const loadUnread = useDataStore((state) => state.loadUnread);
  const markRead = useDataStore((state) => state.markRead);
  const markFolderRead = useDataStore((state) => state.markFolderRead);

  const load = useCallback(() => loadUnread(), [loadUnread]);
  const refresh = useCallback(() => loadUnread(), [loadUnread]);
  const total = Object.values(slice.counts).reduce((sum, value) => sum + value, 0);
  const isUnread = useCallback((path: string) => slice.unreadPaths.includes(path), [slice.unreadPaths]);

  return {
    counts: slice.counts,
    total,
    unreadPaths: slice.unreadPaths,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    load,
    loadUnread,
    refresh,
    markRead,
    markFolderRead,
    isUnread,
  };
}
