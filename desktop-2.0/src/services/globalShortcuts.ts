import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { KeyboardShortcuts } from "../types/data";
import { invokeCommand, isTauriRuntime } from "./invoke";

export interface QuickPasteOpenPayload {
  path: string;
  page?: string;
}

export interface QuickPasteNavigatePayload {
  page: string;
}

export interface RegisteredShortcut {
  action: string;
  accelerator: string;
}

export interface ShortcutIssue {
  action: string;
  accelerator: string;
  message: string;
}

export interface ShortcutRegistrationReport {
  registered: RegisteredShortcut[];
  issues: ShortcutIssue[];
}

/**
 * Subscribe to system-wide shortcut presses forwarded by the Rust layer.
 * Payload: `{ action: "global_search" | "app_search" | "quick_note" | "quick_paste" }`.
 * Outside Tauri this is a no-op.
 */
export async function listenGlobalShortcuts(
  handler: (action: string) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ action?: string }>("global-shortcut", ({ payload }) => {
    const action = payload?.action;
    if (typeof action === "string" && action) handler(action);
  });
}

/** Emitted by the standalone Quick Paste window when a result is chosen. */
export async function listenQuickPasteOpen(
  handler: (payload: QuickPasteOpenPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<QuickPasteOpenPayload>("quick-paste-open", ({ payload }) => {
    if (payload && typeof payload.path === "string" && payload.path) handler(payload);
  });
}

/** Emitted by the standalone Quick Paste window when it runs search/clipboard/settings. */
export async function listenQuickPasteNavigate(
  handler: (payload: QuickPasteNavigatePayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<QuickPasteNavigatePayload>("quick-paste-navigate", ({ payload }) => {
    if (payload && typeof payload.page === "string" && payload.page) handler(payload);
  });
}

/** Emitted by Rust each time the standalone Quick Paste window is shown. */
export async function listenQuickPasteShown(handler: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<null>("quick-paste-shown", () => handler());
}

export async function emitQuickPasteOpen(payload: QuickPasteOpenPayload): Promise<void> {
  if (!isTauriRuntime()) return;
  await emit("quick-paste-open", payload);
}

export async function emitQuickPasteNavigate(page: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await emit("quick-paste-navigate", { page });
}

/** Bring the main window to the front (used after Quick Paste opens content there). */
export async function focusMainWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeCommand<void>("focus_main_window");
}

export async function toggleQuickPaste(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeCommand<void>("toggle_quick_paste");
}

export async function updateGlobalShortcuts(
  shortcuts: KeyboardShortcuts,
): Promise<ShortcutRegistrationReport> {
  return invokeCommand<ShortcutRegistrationReport>("update_global_shortcuts", { shortcuts });
}
