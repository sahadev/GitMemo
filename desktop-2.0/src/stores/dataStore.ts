import { create } from "zustand";
import { commitLibraryChanges, fetchOverview, listenLibraryChanges } from "../services";
import type { CommitResult, DataStatus, OverviewData } from "../types/data";

interface DataState {
  overview: OverviewData | null;
  overviewStatus: DataStatus;
  overviewError: string | null;
  overviewLoadedAt: string | null;

  /** The only entry point for loading/refreshing the overview domain. */
  loadOverview: () => Promise<void>;

  /**
   * Commit local changes, then synchronously reload the overview in the same flow.
   * There is no watcher/event listener for commit changes: the caller that commits
   * awaits this action and the refreshed state is written before it resolves.
   */
  commitAndRefreshOverview: (message: string) => Promise<CommitResult>;

  /**
   * Bridge core "library-changed" events (forwarded by Tauri) into this store.
   * Returns an unsubscribe function. Mounted once by the app shell hook.
   */
  startLibraryChangeBridge: () => () => void;
}

/**
 * Single source of truth for backend data. Each domain has exactly one state slice
 * and one loading action; fetching is triggered by a single owner (page bootstrap,
 * refresh control, or the future backend event bridge) and hooks only select state.
 */
export const useDataStore = create<DataState>()((set, get) => ({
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

  commitAndRefreshOverview: async (message: string) => {
    const result = await commitLibraryChanges(message);
    await get().loadOverview();
    return result;
  },

  startLibraryChangeBridge: () => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listenLibraryChanges(() => {
      if (disposed) return;
      // The overview aggregates every content scope; reload it for any change event.
      void get().loadOverview();
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  },
}));
