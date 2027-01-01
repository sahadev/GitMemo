import type { ClipCleanupResult, ClipSaveOutcome, ClipboardStatus } from "../types/data";
import { invokeCommand } from "./invoke";

/** Read clipboard watcher status, clip count and pending screenshot count. */
export async function getClipboardStatus(): Promise<ClipboardStatus> {
  return invokeCommand<ClipboardStatus>("get_clipboard_status");
}

/** Start clipboard watching (persists `clipboard_autostart = true`). */
export async function startClipboardWatch(): Promise<ClipboardStatus> {
  return invokeCommand<ClipboardStatus>("start_clipboard_watch");
}

/** Stop clipboard watching (persists `clipboard_autostart = false`). */
export async function stopClipboardWatch(): Promise<ClipboardStatus> {
  return invokeCommand<ClipboardStatus>("stop_clipboard_watch");
}

/** Read the system clipboard now and save it as a clip when eligible. */
export async function readClipboardNow(): Promise<ClipSaveOutcome> {
  return invokeCommand<ClipSaveOutcome>("read_clipboard_now");
}

/** Save explicit text content as a clip using the configured redaction/vault rules. */
export async function saveClipboardText(content: string): Promise<ClipSaveOutcome> {
  return invokeCommand<ClipSaveOutcome>("save_clipboard_text", { content });
}

/** Run clip cleanup using retention/quota settings; returns the cleanup summary. */
export async function cleanupClips(): Promise<ClipCleanupResult> {
  return invokeCommand<ClipCleanupResult>("cleanup_clips");
}

/** Read the last persisted cleanup result (or null when never run). */
export async function getCleanupState(): Promise<ClipCleanupResult | null> {
  return invokeCommand<ClipCleanupResult | null>("get_cleanup_state");
}


/** Write text to the system clipboard while suppressing capture for a short window. */
export async function writeClipboardText(text: string, suppressMs = 1500): Promise<void> {
  return invokeCommand<void>("write_clipboard_text", { text, suppressMs });
}


/** Clear the clipboard only if it still contains the given secret. */
export async function clearClipboardIfUnchanged(secret: string): Promise<boolean> {
  return invokeCommand<boolean>("clear_clipboard_if_unchanged", { secret });
}

/** Read raw clipboard text without saving a clip (Control copy/paste bridge). */
export async function readClipboardTextRaw(): Promise<string> {
  return invokeCommand<string>("read_clipboard_text_raw");
}
