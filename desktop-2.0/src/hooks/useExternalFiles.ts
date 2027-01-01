import { useCallback } from "react";
import { useDataStore } from "../stores";

/**
 * External local files index + opened external file detail. List state and
 * opened-file state are separate slices in the store but exposed together.
 * `detail` is the opened file content (alias `data`), with its own status/error.
 */
export function useExternalFiles() {
  const listSlice = useDataStore((state) => state.externalFiles);
  const detailSlice = useDataStore((state) => state.externalFileDetail);
  const loadExternalFiles = useDataStore((state) => state.loadExternalFiles);
  const refreshExternalFiles = useDataStore((state) => state.refreshExternalFiles);
  const addExternalFile = useDataStore((state) => state.addExternalFile);
  const openExternalFile = useDataStore((state) => state.openExternalFile);
  const closeExternalFile = useDataStore((state) => state.closeExternalFile);
  const saveExternalFileDetail = useDataStore((state) => state.saveExternalFileDetail);
  const removeExternalFile = useDataStore((state) => state.removeExternalFile);
  const clearExternalFiles = useDataStore((state) => state.clearExternalFiles);
  const clearMissingExternalFiles = useDataStore((state) => state.clearMissingExternalFiles);
  const revealPath = useDataStore((state) => state.revealPath);
  const setExternalStarred = useDataStore((state) => state.setExternalStarred);
  const pickExternalFile = useDataStore((state) => state.pickExternalFile);

  const load = useCallback(() => loadExternalFiles(), [loadExternalFiles]);
  const refresh = useCallback(() => refreshExternalFiles(), [refreshExternalFiles]);

  return {
    items: listSlice.items,
    total: listSlice.items.length,
    status: listSlice.status,
    loading: listSlice.status === "loading",
    error: listSlice.error,
    loadedAt: listSlice.loadedAt,

    load,
    loadExternalFiles,
    refresh,
    refreshExternalFiles,
    addExternalFile,
    removeExternalFile,
    clearExternalFiles,
    clearMissingExternalFiles,
    revealPath,
    setExternalStarred,
    pickExternalFile,

    externalFileDetail: detailSlice,
    path: detailSlice.path,
    detail: detailSlice.data,
    data: detailSlice.data,
    detailStatus: detailSlice.status,
    detailLoading: detailSlice.status === "loading",
    detailError: detailSlice.error,
    detailLoadedAt: detailSlice.loadedAt,
    openExternalFile,
    closeExternalFile,
    saveExternalFileDetail,
  };
}
