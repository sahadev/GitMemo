import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { LibraryChangeEvent } from "../types/data";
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
