import { useCallback } from "react";
import { useDataStore } from "../stores";

/** Application metadata slice (version, name, platform, data/library dirs). */
export function useAppMeta() {
  const slice = useDataStore((state) => state.appMeta);
  const loadAppMeta = useDataStore((state) => state.loadAppMeta);

  const load = useCallback(() => loadAppMeta(), [loadAppMeta]);
  const refresh = useCallback(() => loadAppMeta(), [loadAppMeta]);

  return {
    appMeta: slice.data,
    data: slice.data,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    load,
    loadAppMeta,
    refresh,
  };
}
