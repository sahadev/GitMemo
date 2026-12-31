import { useCallback } from "react";
import { useDataStore } from "../stores";

/**
 * Clip images cleaner slice: image files under `clips/` plus the pending-sync
 * count. `loadClipImages` loads both in one store action; `refresh` reloads them.
 */
export function useClipImages() {
  const slice = useDataStore((state) => state.clipImages);
  const loadClipImages = useDataStore((state) => state.loadClipImages);
  const deleteClipImage = useDataStore((state) => state.deleteClipImage);
  const undoDeleteImage = useDataStore((state) => state.undoDeleteImage);
  const syncClipImage = useDataStore((state) => state.syncClipImage);
  const syncPendingClipImages = useDataStore((state) => state.syncPendingClipImages);

  const load = useCallback(() => loadClipImages(), [loadClipImages]);
  const refresh = useCallback(() => loadClipImages(), [loadClipImages]);

  return {
    items: slice.items,
    pendingCount: slice.pendingCount,
    pendingClipImageCount: slice.pendingCount,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    load,
    loadClipImages,
    refresh,
    deleteClipImage,
    undoDeleteImage,
    syncClipImage,
    syncPendingClipImages,
  };
}
