import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { EditorConfigFilter, EditorConfigFolder } from "../types/data";

/**
 * Editor config list slice (`claude-config` / `cursor-config`, read-only).
 * `setFolder(folder)` updates the folder and reloads when the slice is active;
 * details still open through the shared `useContentDetail()` hook.
 */
export function useEditorConfig() {
  const slice = useDataStore((state) => state.editorConfig);
  const loadEditorConfig = useDataStore((state) => state.loadEditorConfig);
  const loadMoreEditorConfig = useDataStore((state) => state.loadMoreEditorConfig);
  const refreshEditorConfig = useDataStore((state) => state.refreshEditorConfig);
  const setEditorConfigFolder = useDataStore((state) => state.setEditorConfigFolder);
  const syncEditorConfigSnapshots = useDataStore((state) => state.syncEditorConfigSnapshots);

  const setFolder = useCallback(
    (folder: EditorConfigFolder) => setEditorConfigFolder(folder),
    [setEditorConfigFolder],
  );
  const load = useCallback(
    (params?: Partial<EditorConfigFilter>) => loadEditorConfig(params),
    [loadEditorConfig],
  );
  const loadMore = useCallback(() => loadMoreEditorConfig(), [loadMoreEditorConfig]);
  const refresh = useCallback(() => refreshEditorConfig(), [refreshEditorConfig]);

  return {
    ...slice.filter,
    folder: slice.filter.folder,
    filter: slice.filter,
    items: slice.items,
    total: slice.total,
    hasMore: slice.hasMore,
    status: slice.status,
    loading: slice.status === "loading",
    loadingMore: slice.loadingMore,
    error: slice.error,
    loadedAt: slice.loadedAt,
    setFolder,
    setEditorConfigFolder,
    load,
    loadEditorConfig,
    loadMore,
    loadMoreEditorConfig,
    refresh,
    refreshEditorConfig,
    syncEditorConfigSnapshots,
  };
}
