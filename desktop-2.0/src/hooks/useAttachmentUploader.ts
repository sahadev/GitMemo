import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { SavedAttachment } from "../types/data";

/** Upload pasted/dragged files to the library as attachments. */
export function useAttachmentUploader() {
  const savePastedAttachment = useDataStore((state) => state.savePastedAttachment);
  return useCallback(
    async (file: File): Promise<SavedAttachment> => {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const base64 = btoa(binary);
      return savePastedAttachment(base64, file.type || "application/octet-stream", file.name || null);
    },
    [savePastedAttachment],
  );
}
