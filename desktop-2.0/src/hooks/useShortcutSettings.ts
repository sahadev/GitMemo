import { useMemo } from "react";
import type { KeyboardShortcuts } from "../types/data";
import { useSettings } from "./useSettings";

export const DEFAULT_SHORTCUTS: KeyboardShortcuts = {
  globalSearch: "CmdOrCtrl+Shift+G",
  appSearch: "CmdOrCtrl+K",
  quickNote: "CmdOrCtrl+N",
  findInDocument: "CmdOrCtrl+F",
  editSelected: "CmdOrCtrl+E",
  deleteSelected: "CmdOrCtrl+Delete",
  refreshSelected: "CmdOrCtrl+R",
  favoriteSelected: "CmdOrCtrl+Shift+S",
  toggleSplitPreview: "CmdOrCtrl+\\",
  copySelected: "CmdOrCtrl+Shift+C",
  moreActions: "CmdOrCtrl+.",
};

/** Resolved, always-complete keyboard shortcuts from settings (defaults as fallback). */
export function useShortcutSettings(): KeyboardShortcuts {
  const { settings } = useSettings();
  return useMemo(
    () => ({ ...DEFAULT_SHORTCUTS, ...(settings?.shortcuts ?? {}) }),
    [settings?.shortcuts],
  );
}

/** Format an accelerator for display in tooltips/buttons. */
export function formatShortcutLabel(shortcut: string, os: string): string {
  const parts = shortcut.split("+").map((part) => part.trim()).filter(Boolean);
  if (os !== "macos") return parts.join("+");
  const symbols: Record<string, string> = {
    cmdorctrl: "⌘",
    cmd: "⌘",
    command: "⌘",
    ctrl: "⌃",
    control: "⌃",
    alt: "⌥",
    option: "⌥",
    shift: "⇧",
    delete: "⌫",
    backspace: "⌫",
    enter: "↵",
    escape: "Esc",
  };
  return parts
    .map((part) => symbols[part.toLowerCase()] ?? part)
    .join(parts.length > 1 ? "" : "");
}
