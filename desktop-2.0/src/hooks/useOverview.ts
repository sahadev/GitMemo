import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { RecentActivityItem } from "../types/data";

const EMPTY_ACTIVITY: RecentActivityItem[] = [];

/**
 * Read-only view of the global overview domain. It never triggers a query itself;
 * a single owner (page bootstrap / refresh control / event bridge) calls
 * `loadOverview()` on the store.
 */
export function useOverview() {
  const overview = useDataStore((state) => state.overview);
  const status = useDataStore((state) => state.overviewStatus);
  const error = useDataStore((state) => state.overviewError);
  const loadedAt = useDataStore((state) => state.overviewLoadedAt);
  const loadOverview = useDataStore((state) => state.loadOverview);
  const commitAndRefreshOverview = useDataStore((state) => state.commitAndRefreshOverview);

  const refresh = useCallback(() => loadOverview(), [loadOverview]);

  return {
    /** Initial load / explicit reload through the store's only overview action. */
    loadOverview,
    overview,
    stats: overview?.stats ?? null,
    recentActivity: overview?.recentActivity ?? EMPTY_ACTIVITY,
    storage: overview?.storage ?? null,
    cli: overview?.cli ?? null,
    meta: overview?.meta ?? null,
    status,
    loading: status === "loading",
    error,
    loadedAt,
    refresh,
    /** Commit then synchronously reload the overview before resolving. */
    commitAndRefreshOverview,
  };
}
