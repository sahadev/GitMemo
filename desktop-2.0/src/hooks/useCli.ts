import { useCallback } from "react";
import { useDataStore } from "../stores";

/**
 * Standalone CLI status slice (separate from the overview's embedded `cli`).
 * `loadCli()` calls `get_cli_status`; `refreshCli()` calls `detect_cli`.
 */
export function useCli() {
  const slice = useDataStore((state) => state.cli);
  const loadCli = useDataStore((state) => state.loadCli);
  const refreshCli = useDataStore((state) => state.refreshCli);

  const load = useCallback(() => loadCli(), [loadCli]);
  const refresh = useCallback(() => refreshCli(), [refreshCli]);

  return {
    cli: slice.data,
    data: slice.data,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    load,
    loadCli,
    refresh,
    refreshCli,
  };
}
