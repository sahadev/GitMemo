import { invoke } from "@tauri-apps/api/core";

/** True when the UI is running inside the Tauri webview rather than a plain browser. */
export function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown };
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

/**
 * Low-level Tauri IPC wrapper. Only service modules may call this; React hooks and
 * components must go through the global data store.
 */
export async function invokeCommand<T>(
  command: string,
  args?: Record<string, unknown>,
  timeoutMs?: number,
): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(`Tauri command "${command}" is unavailable outside the desktop runtime.`);
  }
  if (!timeoutMs) return invoke<T>(command, args);
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      invoke<T>(command, args),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Request timed out: ${command}`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
