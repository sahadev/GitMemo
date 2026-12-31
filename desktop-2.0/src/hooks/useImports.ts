import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { ImportsFilter } from "../types/data";

/**
 * Global imports list slice (`folder: "imports"`, includes `notes/imports/`)
 * plus import action state (`importing`, `lastImportResult`, rejected reasons).
 * `pickAndImportFiles(mode)` opens the native picker (null on cancel) and imports;
 * successful imports reload loaded imports/notes lists and overview before resolving.
 */
export function useImports() {
  const slice = useDataStore((state) => state.imports);
  const importActions = useDataStore((state) => state.importActions);
  const loadImports = useDataStore((state) => state.loadImports);
  const loadMoreImports = useDataStore((state) => state.loadMoreImports);
  const refreshImports = useDataStore((state) => state.refreshImports);
  const deleteContent = useDataStore((state) => state.deleteContent);
  const undoDelete = useDataStore((state) => state.undoDelete);
  const setFavorite = useDataStore((state) => state.setFavorite);
  const saveContent = useDataStore((state) => state.saveContent);
  const checkImportPaths = useDataStore((state) => state.checkImportPaths);
  const importPaths = useDataStore((state) => state.importPaths);
  const importMarkdownPaths = useDataStore((state) => state.importMarkdownPaths);
  const pickAndImportFiles = useDataStore((state) => state.pickAndImportFiles);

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

    importing: importActions.importing,
    importMode: importActions.mode,
    importingMode: importActions.mode,
    lastImportResult: importActions.lastResult,
    importError: importActions.error,
    lastImportCheck: importActions.lastCheck,
    lastCheckResult: importActions.lastCheck,
    checkResult: importActions.lastCheck,
    importCheckedAt: importActions.checkedAt,
    checkImportPaths,
    importPaths,
    importMarkdownPaths,
    pickAndImportFiles,
  };
}
