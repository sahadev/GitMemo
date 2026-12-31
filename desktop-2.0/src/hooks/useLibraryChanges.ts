import { useEffect } from "react";
import { useDataStore } from "../stores";

/**
 * App-shell hook: subscribes once to core change notifications forwarded by the
 * desktop Rust layer and triggers the affected domain reloads through the store.
 * Components never subscribe to backend events directly.
 */
export function useLibraryChanges() {
  const startLibraryChangeBridge = useDataStore((state) => state.startLibraryChangeBridge);

  useEffect(() => startLibraryChangeBridge(), [startLibraryChangeBridge]);
}
