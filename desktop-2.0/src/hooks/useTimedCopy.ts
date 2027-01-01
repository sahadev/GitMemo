import { useCallback, useEffect, useRef, useState } from "react";
import { useDataStore } from "../stores";
import { useToast } from "./useToast";
import { t } from "../i18n";

async function writeClipboardText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // fall through to the legacy path
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  textarea.remove();
  if (!ok) throw new Error("Clipboard is unavailable");
}

export interface UseTimedCopyOptions {
  resetDelay?: number;
  successMessage?: string;
  errorPrefix?: string;
}

/**
 * Copy text to the system clipboard and expose a timed `copied` marker for button feedback.
 * Uses the browser clipboard API first, with a textarea/execCommand fallback.
 */
export function useTimedCopy<T extends string | boolean = boolean>({
  resetDelay = 1500,
  successMessage,
  errorPrefix = t("Copy failed"),
}: UseTimedCopyOptions = {}) {
  const { showToast } = useToast();
  const writeViaStore = useDataStore((state) => state.writeClipboardText);
  const [copied, setCopied] = useState<T | null>(null);
  const timersRef = useRef(new Map<T, number>());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const markCopied = useCallback(
    (marker: T) => {
      setCopied(marker);
      const previous = timersRef.current.get(marker);
      if (previous !== undefined) window.clearTimeout(previous);
      const timer = window.setTimeout(() => {
        timersRef.current.delete(marker);
        setCopied((current) => (current === marker ? null : current));
      }, resetDelay);
      timersRef.current.set(marker, timer);
    },
    [resetDelay],
  );

  const copyText = useCallback(
    async (text: string, marker: T = true as T): Promise<boolean> => {
      try {
        try {
          await writeViaStore(text, 1500);
        } catch {
          await writeClipboardText(text);
        }
        markCopied(marker);
        if (successMessage) showToast(successMessage, { tone: "success" });
        return true;
      } catch (error) {
        showToast(t("{0}: {1}", errorPrefix, error instanceof Error ? error.message : String(error)), { tone: "error" });
        return false;
      }
    },
    [errorPrefix, markCopied, showToast, successMessage, writeViaStore],
  );

  const clearCopied = useCallback(() => setCopied(null), []);

  return { copied, copyText, markCopied, clearCopied };
}
