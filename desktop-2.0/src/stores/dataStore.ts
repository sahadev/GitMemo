import { create } from "zustand";
import { fetchOverview } from "../services";
import type { DataStatus, OverviewData } from "../types/data";

interface DataState {
  overview: OverviewData | null;
  overviewStatus: DataStatus;
  overviewError: string | null;
  overviewLoadedAt: string | null;

  /** The only entry point for loading/refreshing the overview domain. */
  loadOverview: () => Promise<void>;
}

/**
 * Single source of truth for backend data. Each domain has exactly one state slice
 * and one loading action; fetching is triggered by a single owner (page bootstrap,
 * refresh control, or the future backend event bridge) and hooks only select state.
 */
export const useDataStore = create<DataState>()((set) => ({
  overview: null,
  overviewStatus: "idle",
  overviewError: null,
  overviewLoadedAt: null,

  loadOverview: async () => {
    set({ overviewStatus: "loading", overviewError: null });
    try {
      const overview = await fetchOverview();
      set({
        overview,
        overviewStatus: "ready",
        overviewError: null,
        overviewLoadedAt: new Date().toISOString(),
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      set({ overviewStatus: "error", overviewError: message });
    }
  },
}));
