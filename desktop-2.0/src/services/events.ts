import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { LibraryChangeEvent, SyncNowResult } from "../types/data";
import { isTauriRuntime } from "./invoke";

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
