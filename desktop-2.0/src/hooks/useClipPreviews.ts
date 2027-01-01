import { useEffect } from "react";
import { useDataStore } from "../stores";

/**
 * Lazily read one clip image as a data URL for card / cleaner thumbnails.
 * Reads the clip-previews slice and triggers loading only when missing and
 * `enabled` is true (used to defer off-screen thumbnails).
 */
export function useClipImagePreview(imagePath?: string, enabled = true) {
  const entry = useDataStore((state) =>
    imagePath ? state.clipPreviews.entries[imagePath] : undefined,
  );
  const loadClipPreview = useDataStore((state) => state.loadClipPreview);

  useEffect(() => {
    if (!imagePath || !enabled || entry) return;
    void loadClipPreview(imagePath);
  }, [imagePath, enabled, entry, loadClipPreview]);

  return {
    src: entry?.status === "ready" ? entry.dataUrl ?? null : null,
    status: entry?.status ?? "idle",
    error: entry?.error ?? null,
  };
}
