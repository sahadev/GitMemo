import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { FavoriteEntry } from "../types/data";

/**
 * Global favorites slice. Unfavoriting reloads the favorites list (when loaded)
 * and patches starred flags in loaded lists/detail/search consistently.
 */
export function useFavorites() {
  const slice = useDataStore((state) => state.favorites);
  const loadFavorites = useDataStore((state) => state.loadFavorites);
  const setFavorite = useDataStore((state) => state.setFavorite);

  const refresh = useCallback(() => loadFavorites(), [loadFavorites]);
  const refreshFavorites = useCallback(() => loadFavorites(), [loadFavorites]);
  const unfavorite = useCallback(
    (entry: FavoriteEntry) => {
      const target = entry.relPath ?? entry.absolutePath;
      if (!target) return Promise.reject(new Error("Favorite has no path"));
      return setFavorite(target, false);
    },
    [setFavorite],
  );

  return {
    items: slice.items,
    total: slice.items.length,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    load: loadFavorites,
    loadFavorites,
    refresh,
    refreshFavorites,
    setFavorite,
    unfavorite,
  };
}
