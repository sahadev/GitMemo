import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { SettingsUpdate } from "../types/data";

/**
 * Global settings slice. No auto-fetch: the page calls `loadSettings()` on mount.
 * `updateSettings(partial)` merges with the loaded settings (or backend defaults)
 * and persists via `save_settings`, updating the slice with the normalized result.
 */
export function useSettings() {
  const slice = useDataStore((state) => state.settings);
  const loadSettings = useDataStore((state) => state.loadSettings);
  const saveSettings = useDataStore((state) => state.saveSettings);
  const updateSettings = useDataStore((state) => state.updateSettings);

  const load = useCallback(() => loadSettings(), [loadSettings]);
  const refresh = useCallback(() => loadSettings(), [loadSettings]);
  const update = useCallback(
    (partial: SettingsUpdate) => updateSettings(partial),
    [updateSettings],
  );

  return {
    settings: slice.data,
    data: slice.data,
    status: slice.status,
    loading: slice.status === "loading",
    saving: slice.saving,
    error: slice.error,
    loadedAt: slice.loadedAt,
    load,
    loadSettings,
    refresh,
    saveSettings,
    update,
    updateSettings,
  };
}
