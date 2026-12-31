import { useCallback } from "react";
import { useDataStore } from "../stores";

/**
 * Git status, manual sync, remote test, sync logs and crash logs.
 * `syncNow()` sets the sync state to syncing, runs `sync_now`, then refreshes
 * git status (always), sync logs (when loaded) and overview (when loaded).
 * `testRemote()` returns the backend message or rejects with the error message
 * (and refreshes sync logs if they are loaded, since failures append a log).
 */
export function useGitSync() {
  const gitStatusSlice = useDataStore((state) => state.gitStatus);
  const sync = useDataStore((state) => state.sync);
  const syncLogsSlice = useDataStore((state) => state.syncLogs);
  const crashLogsSlice = useDataStore((state) => state.crashLogs);
  const loadGitStatus = useDataStore((state) => state.loadGitStatus);
  const syncNow = useDataStore((state) => state.syncNow);
  const testRemote = useDataStore((state) => state.testRemote);
  const loadSyncLogs = useDataStore((state) => state.loadSyncLogs);
  const clearSyncLogs = useDataStore((state) => state.clearSyncLogs);
  const loadCrashLogs = useDataStore((state) => state.loadCrashLogs);
  const clearCrashLogs = useDataStore((state) => state.clearCrashLogs);

  const refreshGitStatus = useCallback(() => loadGitStatus(), [loadGitStatus]);

  return {
    gitStatus: gitStatusSlice.data,
    status: gitStatusSlice.status,
    loading: gitStatusSlice.status === "loading",
    error: gitStatusSlice.error,
    loadedAt: gitStatusSlice.loadedAt,

    sync,
    syncState: sync.state,
    syncMessage: sync.message,
    lastSyncResult: sync.lastResult,
    syncing: sync.state === "syncing",

    syncLogs: syncLogsSlice.items,
    syncLogsStatus: syncLogsSlice.status,
    syncLogsLoading: syncLogsSlice.status === "loading",
    syncLogsError: syncLogsSlice.error,
    syncLogsLoadedAt: syncLogsSlice.loadedAt,

    crashLogs: crashLogsSlice.items,
    crashLogsStatus: crashLogsSlice.status,
    crashLogsLoading: crashLogsSlice.status === "loading",
    crashLogsError: crashLogsSlice.error,
    crashLogsLoadedAt: crashLogsSlice.loadedAt,

    loadGitStatus,
    refreshGitStatus,
    syncNow,
    testRemote,
    loadSyncLogs,
    clearSyncLogs,
    loadCrashLogs,
    clearCrashLogs,
  };
}
