import { useDataStore } from "../stores";

/**
 * Runtime slice: SSH public key, update check, git remote/branch updates and
 * content reveal. These actions are also exposed on `useGitSync()` for the
 * Settings page; `revealContent` is also exposed on `useContentDetail()`.
 */
export function useRuntime() {
  const runtime = useDataStore((state) => state.runtime);
  const loadSshPublicKey = useDataStore((state) => state.loadSshPublicKey);
  const setRemote = useDataStore((state) => state.setRemote);
  const setBranch = useDataStore((state) => state.setBranch);
  const revealContent = useDataStore((state) => state.revealContent);
  const checkForUpdates = useDataStore((state) => state.checkForUpdates);
  const installAppUpdate = useDataStore((state) => state.installAppUpdate);
  const openExternalUrl = useDataStore((state) => state.openExternalUrl);
  const printCurrentWindow = useDataStore((state) => state.printCurrentWindow);
  const saveImageToLocal = useDataStore((state) => state.saveImageToLocal);
  const copyImageToClipboard = useDataStore((state) => state.copyImageToClipboard);
  const revealPath = useDataStore((state) => state.revealPath);
  const classifyExternalOpen = useDataStore((state) => state.classifyExternalOpen);

  return {
    sshPublicKey: runtime.sshPublicKey,
    sshPublicKeyStatus: runtime.sshPublicKeyStatus,
    sshPublicKeyLoading: runtime.sshPublicKeyStatus === "loading",
    sshPublicKeyError: runtime.sshPublicKeyError,
    sshPublicKeyLoadedAt: runtime.sshPublicKeyLoadedAt,
    updateCheck: runtime.updateCheck,
    latestVersion: runtime.updateCheck?.latestVersion ?? null,
    releaseUrl: runtime.updateCheck?.releaseUrl ?? null,
    publishedAt: runtime.updateCheck?.publishedAt ?? null,
    updateNotes: runtime.updateCheck?.notes ?? null,
    updateCheckStatus: runtime.updateCheckStatus,
    updateCheckLoading: runtime.updateCheckStatus === "loading",
    updateCheckError: runtime.updateCheckError,
    updateCheckLoadedAt: runtime.updateCheckLoadedAt,
    loadSshPublicKey,
    setRemote,
    setBranch,
    revealContent,
    checkForUpdates,
    updateInstallStatus: runtime.updateInstallStatus,
    updateInstallProgress: runtime.updateInstallProgress,
    updateInstallError: runtime.updateInstallError,
    installAppUpdate,
    openExternalUrl,
    printCurrentWindow,
    saveImageToLocal,
    copyImageToClipboard,
    revealPath,
    classifyExternalOpen,
  };
}
