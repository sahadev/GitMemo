import { useCallback } from "react";
import { useDataStore } from "../stores";

/** Print the current print-only document; falls back to window.print outside Tauri. */
export function useDocumentPrint() {
  const printCurrentWindow = useDataStore((state) => state.printCurrentWindow);
  return useCallback(async () => {
    try {
      await printCurrentWindow();
    } catch {
      window.print();
    }
  }, [printCurrentWindow]);
}
