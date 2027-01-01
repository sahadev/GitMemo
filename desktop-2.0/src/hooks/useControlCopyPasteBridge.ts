import { useEffect } from "react";
import { useDataStore } from "../stores";
import { usePlatformFlags, useSettings } from "./index";
import { insertTextIntoInput, isEditableElement, selectedTextFor } from "../utils/controlCopyPaste";

/**
 * When enabled on macOS, make Ctrl+C / Ctrl+V behave like Cmd+C / Cmd+V inside
 * GitMemo so users with external keyboards can copy/paste text naturally.
 */
export function useControlCopyPasteBridge() {
  const { settings } = useSettings();
  const { os } = usePlatformFlags();
  const writeClipboardText = useDataStore((state) => state.writeClipboardText);
  const readClipboardTextRaw = useDataStore((state) => state.readClipboardTextRaw);
  const enabled = os === "macos" && Boolean(settings?.controlCopyPaste);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== "c" && key !== "v") return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-shortcut-recorder='true']")) return;
      if (key === "c") {
        const selected = selectedTextFor(document.activeElement);
        if (!selected) return;
        event.preventDefault();
        void writeClipboardText(selected, 1200);
        return;
      }
      const active = document.activeElement;
      if (!isEditableElement(active)) return;
      event.preventDefault();
      void readClipboardTextRaw()
        .then((text) => {
          if (text) insertTextIntoInput(active, text);
        })
        .catch(() => {});
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, readClipboardTextRaw, writeClipboardText]);
}
