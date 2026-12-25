import { invoke } from "@tauri-apps/api/core";

export async function invokeWithTimeout<T>(
  command: string,
  args?: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<T> {
  let timer: number | null = null;
  try {
    return await Promise.race([
      invoke<T>(command, args),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(new Error(`Invoke timed out: ${command}`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}
