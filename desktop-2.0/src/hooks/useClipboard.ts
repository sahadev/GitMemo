import { useCallback } from "react";
import { useDataStore } from "../stores";

/**
 * Clipboard capture slice: watcher status, clip/image counts, cleanup summary.
 * `loading` is true while any clipboard request is in flight; `statusState`
 * tracks get_clipboard_status; `actionError` holds the last failed action error.
 * Save/read/cleanup actions rely on the `library-changed` bridge (scope clips)
 * to refresh clips/clip-images/overview and refresh clipboard status themselves.
 */
export function useClipboard() {
  const slice = useDataStore((state) => state.clipboard);
  const loadClipboardStatus = useDataStore((state) => state.loadClipboardStatus);
  const loadCleanupState = useDataStore((state) => state.loadCleanupState);
  const startClipboardWatch = useDataStore((state) => state.startClipboardWatch);
  const stopClipboardWatch = useDataStore((state) => state.stopClipboardWatch);
  const toggleClipboardWatch = useDataStore((state) => state.toggleClipboardWatch);
  const readClipboardNow = useDataStore((state) => state.readClipboardNow);
  const saveClipboardText = useDataStore((state) => state.saveClipboardText);
  const cleanupClips = useDataStore((state) => state.cleanupClips);
  const writeClipboardText = useDataStore((state) => state.writeClipboardText);
  const clearClipboardIfUnchanged = useDataStore((state) => state.clearClipboardIfUnchanged);
  const copyContentToClipboard = useDataStore((state) => state.copyContentToClipboard);
  const readClipboardTextRaw = useDataStore((state) => state.readClipboardTextRaw);

  const refresh = useCallback(() => loadClipboardStatus(), [loadClipboardStatus]);
  const status = slice.status;

  return {
    status,
    watching: status?.watching ?? false,
    clipsCount: status?.clipsCount ?? 0,
    pendingImages: status?.pendingImages ?? 0,
    cleanup: slice.cleanup,
    statusState: slice.statusState,
    statusLoading: slice.statusState === "loading",
    loading: slice.loading,
    busy: slice.loading,
    error: slice.error,
    actionError: slice.actionError,
    loadedAt: slice.loadedAt,
    cleanupLoadedAt: slice.cleanupLoadedAt,
    load: loadClipboardStatus,
    refresh,
    loadClipboardStatus,
    loadStatus: loadClipboardStatus,
    loadCleanupState,
    startClipboardWatch,
    stopClipboardWatch,
    toggleClipboardWatch,
    readClipboardNow,
    saveClipboardText,
    cleanupClips,
    writeClipboardText,
    clearClipboardIfUnchanged,
    copyContentToClipboard,
    readClipboardTextRaw,
  };
}
