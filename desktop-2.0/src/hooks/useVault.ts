import { useDataStore } from "../stores";

/**
 * Vault slice: status, entry metadata list, and revealed detail.
 * `status` is the VaultStatus object (or null); `statusState` is its load state;
 * `loading` is true while any vault action is in flight; `actionError` holds the
 * last failed unlock/init/reveal/delete error. `lockVault()` clears entries and
 * revealed detail; `deleteVaultEntry(id)` reloads entries and status.
 */
export function useVault() {
  const slice = useDataStore((state) => state.vault);
  const loadVaultStatus = useDataStore((state) => state.loadVaultStatus);
  const initVault = useDataStore((state) => state.initVault);
  const unlockVault = useDataStore((state) => state.unlockVault);
  const lockVault = useDataStore((state) => state.lockVault);
  const loadVaultEntries = useDataStore((state) => state.loadVaultEntries);
  const revealVaultEntry = useDataStore((state) => state.revealVaultEntry);
  const clearRevealed = useDataStore((state) => state.clearRevealed);
  const deleteVaultEntry = useDataStore((state) => state.deleteVaultEntry);

  const status = slice.status;

  return {
    status,
    enabled: status?.enabled ?? false,
    initialized: status?.initialized ?? false,
    locked: status?.locked ?? false,
    entryCount: status?.entryCount ?? 0,
    entries: slice.entries,
    revealed: slice.revealed,
    statusState: slice.statusState,
    statusLoading: slice.statusState === "loading",
    loading: slice.loading,
    busy: slice.loading,
    error: slice.error,
    actionError: slice.actionError,
    loadedAt: slice.loadedAt,
    entriesLoadedAt: slice.entriesLoadedAt,
    loadVaultStatus,
    loadStatus: loadVaultStatus,
    initVault,
    unlockVault,
    lockVault,
    loadVaultEntries,
    loadEntries: loadVaultEntries,
    revealVaultEntry,
    clearRevealed,
    deleteVaultEntry,
  };
}
