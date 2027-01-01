import { useEffect, useRef } from "react";
import { usePageActive } from "./usePageActive";

export interface ShortcutBinding {
  /** e.g. "CmdOrCtrl+K", "CmdOrCtrl+Shift+P", "Escape", "CmdOrCtrl+Delete". */
  shortcut: string;
  handler: (event: KeyboardEvent) => void;
  enabled?: boolean;
  /** Allow firing while focus is in an input/textarea/select/contenteditable. */
  allowInEditable?: boolean;
  /** Defaults to true when the shortcut matches. */
  preventDefault?: boolean;
}

const MODIFIER_KEYS = new Set(["alt", "altgraph", "control", "ctrl", "meta", "os", "shift", "super"]);

const NAMED_KEYS: Record<string, string> = {
  " ": "Space",
  spacebar: "Space",
  esc: "Escape",
  escape: "Escape",
  del: "Delete",
  delete: "Delete",
  backspace: "Backspace",
  return: "Enter",
  enter: "Enter",
  tab: "Tab",
  arrowup: "ArrowUp",
  up: "ArrowUp",
  arrowdown: "ArrowDown",
  down: "ArrowDown",
  arrowleft: "ArrowLeft",
  left: "ArrowLeft",
  arrowright: "ArrowRight",
  right: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  insert: "Insert",
};

export function normalizeShortcutKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (NAMED_KEYS[lower]) return NAMED_KEYS[lower];
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(lower)) return lower.toUpperCase();
  if (trimmed.length === 1) return trimmed.toUpperCase();
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

export interface ParsedShortcut {
  cmdOrCtrl: boolean;
  cmd: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export function parseShortcut(shortcut: string): ParsedShortcut | null {
  const tokens = shortcut.split("+").map((token) => token.trim()).filter(Boolean);
  let cmdOrCtrl = false;
  let cmd = false;
  let ctrl = false;
  let alt = false;
  let shift = false;
  let key = "";

  for (const token of tokens) {
    const normalized = token.toLowerCase().replace(/\s+/g, "");
    if (["cmdorctrl", "cmdorcontrol", "commandorctrl", "commandorcontrol"].includes(normalized)) cmdOrCtrl = true;
    else if (["cmd", "command", "meta", "super"].includes(normalized)) cmd = true;
    else if (["ctrl", "control"].includes(normalized)) ctrl = true;
    else if (["alt", "option"].includes(normalized)) alt = true;
    else if (normalized === "shift") shift = true;
    else if (!key) key = normalizeShortcutKey(token);
    else return null;
  }

  if (!key || MODIFIER_KEYS.has(key.toLowerCase())) return null;
  return { cmdOrCtrl, cmd, ctrl, alt, shift, key };
}

export function shortcutMatches(event: KeyboardEvent, shortcut: string): boolean {
  if (event.isComposing) return false;
  const parsed = parseShortcut(shortcut);
  if (!parsed) return false;
  const key = normalizeShortcutKey(event.key);
  const keyMatches =
    key.toLowerCase() === parsed.key.toLowerCase() ||
    (parsed.key === "Delete" && (key === "Delete" || key === "Backspace")) ||
    (parsed.key === "Backspace" && (key === "Backspace" || key === "Delete"));
  if (!keyMatches) return false;

  const cmdOrCtrlMatches = parsed.cmdOrCtrl ? event.metaKey || event.ctrlKey : true;
  const cmdMatches = parsed.cmd ? event.metaKey : !event.metaKey || parsed.cmdOrCtrl;
  const ctrlMatches = parsed.ctrl ? event.ctrlKey : !event.ctrlKey || parsed.cmdOrCtrl;
  return (
    cmdOrCtrlMatches &&
    cmdMatches &&
    ctrlMatches &&
    event.altKey === parsed.alt &&
    event.shiftKey === parsed.shift
  );
}

export function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return Boolean(target.closest('[contenteditable="true"], [contenteditable="plaintext-only"]'));
}

/**
 * Register a set of global keyboard shortcuts. Bindings are read through a ref so inline arrays
 * and handlers don't re-attach listeners on every render.
 */
export function useKeyboardShortcuts(bindings: ShortcutBinding[], options: { enabled?: boolean; target?: Window | Document } = {}) {
  const { enabled = true, target } = options;
  const pageActive = usePageActive();
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    if (!enabled || !pageActive) return;
    const view = target ?? window;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const editable = isEditableShortcutTarget(event.target);
      for (const binding of bindingsRef.current) {
        if (binding.enabled === false) continue;
        if (editable && !binding.allowInEditable) continue;
        if (!shortcutMatches(event, binding.shortcut)) continue;
        if (binding.preventDefault !== false) event.preventDefault();
        binding.handler(event);
        break;
      }
    };
    view.addEventListener("keydown", handleKeyDown as EventListener);
    return () => view.removeEventListener("keydown", handleKeyDown as EventListener);
  }, [enabled, target, pageActive]);
}

/** Convenience wrapper for a single shortcut. */
export function useKeyboardShortcut(
  shortcut: string,
  handler: (event: KeyboardEvent) => void,
  options: Omit<ShortcutBinding, "shortcut" | "handler"> = {},
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useKeyboardShortcuts([{ shortcut, handler: (event) => handlerRef.current(event), ...options }], {
    enabled: options.enabled,
  });
}
