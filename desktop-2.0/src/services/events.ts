import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { ExternalFileChangedEvent, GitSyncEvent, InitStep, LibraryChangeEvent, SyncNowResult, UpdaterProgress } from "../types/data";
import { invokeCommand, isTauriRuntime } from "./invoke";

/**
 * Subscribe to core commit change notifications forwarded by the desktop Rust
 * layer. Returns an unlisten function; outside Tauri this is a no-op.
 */
export async function listenLibraryChanges(
  handler: (event: LibraryChangeEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<LibraryChangeEvent>("library-changed", ({ payload }) => {
    handler(payload);
  });
}

/** Tray clipboard toggle emits the resulting watching state. */
export async function listenClipboardStatusChanged(
  handler: (watching: boolean) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<boolean>("clipboard-status-changed", ({ payload }) => {
    handler(Boolean(payload));
  });
}

/** Tray "Sync now" emits the sync result after it finishes. */
export async function listenTraySyncFinished(
  handler: (result: SyncNowResult) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<SyncNowResult>("tray-sync-finished", ({ payload }) => {
    handler(payload);
  });
}


/** Background git queue started a commit/push cycle. */
export async function listenGitSyncStarted(handler: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("git-sync-start", () => handler());
}

/** Background git queue finished a commit/push cycle. */
export async function listenGitSyncFinished(
  handler: (event: GitSyncEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<GitSyncEvent>("git-sync-end", ({ payload }) => handler(payload));
}

/** Active external/editor file changed on disk (polling watcher). */
export async function listenExternalFileChanged(
  handler: (event: ExternalFileChangedEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<ExternalFileChangedEvent>("external-file-changed", ({ payload }) => handler(payload));
}

/** OS file-association open request (double-click / Open With). */
export async function listenSystemOpenFile(handler: (filePath: string) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("system-open-file", ({ payload }) => {
    if (typeof payload === "string" && payload.trim()) handler(payload);
  });
}

/** Drain file paths that arrived before the frontend listener was ready. */
export async function appReady(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await invokeCommand<string[]>("app_ready");
  } catch {
    return [];
  }
}

/** Live per-step progress emitted while onboarding initializes the library. */
export async function listenSetupInitProgress(
  handler: (step: InitStep) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<InitStep>("setup-init-progress", ({ payload }) => handler(payload));
}

/** In-app updater download progress. */
export async function listenUpdaterProgress(
  handler: (progress: UpdaterProgress) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<UpdaterProgress>("updater-progress", ({ payload }) => handler(payload));
}
