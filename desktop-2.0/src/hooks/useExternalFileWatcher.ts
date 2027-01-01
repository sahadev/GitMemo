import { useEffect, useRef } from "react";
import { useDataStore } from "../stores";
import type { ExternalFileChangedEvent } from "../types/data";

/**
 * Poll one active external/editor file for on-disk changes while its modal is
 * open. Calls `onChanged` whenever the watcher reports a modification.
 */
export function useExternalFileWatcher(
  filePath: string | null,
  active: boolean,
  onChanged: (event: ExternalFileChangedEvent) => void,
) {
  const watchExternalFileChanges = useDataStore((state) => state.watchExternalFileChanges);
  const handlerRef = useRef(onChanged);
  handlerRef.current = onChanged;

  useEffect(() => {
    if (!active || !filePath) return;
    let disposed = false;
    let cleanup: (() => void) | null = null;
    void watchExternalFileChanges(filePath, (event) => {
      if (!disposed) handlerRef.current(event);
    })
      .then((stop) => {
        if (disposed) stop();
        else cleanup = stop;
      })
      .catch(() => {
        /* watcher unavailable outside Tauri */
      });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [active, filePath, watchExternalFileChanges]);
}
