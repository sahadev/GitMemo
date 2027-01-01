import { useCallback } from "react";
import { useDataStore } from "../stores";

/** Bootstrap state slice (initialized/libraryReady/config presence). No auto-fetch. */
export function useBootstrap() {
  const slice = useDataStore((state) => state.bootstrap);
  const loadBootstrapState = useDataStore((state) => state.loadBootstrapState);
  const refreshBootstrap = useCallback(() => loadBootstrapState(), [loadBootstrapState]);

  return {
    bootstrap: slice.state,
    state: slice.state,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    load: loadBootstrapState,
    loadBootstrapState,
    refreshBootstrap,
    refresh: refreshBootstrap,
  };
}
