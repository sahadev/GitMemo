import { useCallback, useEffect } from "react";
import { OVERVIEW_QUERY_KEY, useDataStore } from "../stores";
import type { OverviewData, QuerySnapshot, RecentActivityItem } from "../types/data";

const EMPTY_ACTIVITY: RecentActivityItem[] = [];

/**
 * Homepage overview data derived from the global data store.
 * Mounting it triggers the store's `loadOverview()` action (which talks to the logic layer);
 * components never call services or Tauri commands directly.
 */
export function useOverview() {
  const snapshot = useDataStore(
    (state) => state.queries[OVERVIEW_QUERY_KEY] as QuerySnapshot<OverviewData> | undefined,
  );
  const loadOverview = useDataStore((state) => state.loadOverview);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const refresh = useCallback(() => loadOverview(true), [loadOverview]);

  const data = snapshot?.data ?? null;
  return {
    overview: data,
    stats: data?.stats ?? null,
    recentActivity: data?.recentActivity ?? EMPTY_ACTIVITY,
    storage: data?.storage ?? null,
    cli: data?.cli ?? null,
    meta: data?.meta ?? null,
    status: snapshot?.status ?? "idle",
    loading: snapshot?.status === "loading",
    error: snapshot?.error ?? null,
    loadedAt: snapshot?.loadedAt ?? null,
    refresh,
  };
}
