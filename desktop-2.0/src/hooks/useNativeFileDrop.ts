import { useEffect, useRef } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

/** Subscribe to native OS file drops (Tauri webview drag-drop events). */
export function useNativeFileDrop(onDrop: (paths: string[]) => void, enabled = true) {
  const handlerRef = useRef(onDrop);
  handlerRef.current = onDrop;

  useEffect(() => {
    if (!enabled) return;
    const w = window as unknown as { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown };
    if (!w.__TAURI_INTERNALS__ && !w.__TAURI__) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (disposed) return;
        if (event.payload.type === "drop" && Array.isArray(event.payload.paths)) {
          const paths = event.payload.paths.filter((path): path is string => typeof path === "string" && path.length > 0);
          if (paths.length > 0) handlerRef.current(paths);
        }
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {
        /* drag-drop unavailable outside the desktop webview */
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [enabled]);
}
