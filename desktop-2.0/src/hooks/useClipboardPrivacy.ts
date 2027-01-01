import { useCallback, useState } from "react";

const PRIVACY_CONFIRMED_KEY = "gitmemo-clipboard-privacy-confirmed";

/** First-time clipboard capture consent persisted on this device. */
export function useClipboardPrivacy() {
  const [isConfirmed, setIsConfirmed] = useState(() => {
    try {
      return localStorage.getItem(PRIVACY_CONFIRMED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const confirm = useCallback(() => {
    try {
      localStorage.setItem(PRIVACY_CONFIRMED_KEY, "true");
    } catch {
      /* localStorage unavailable */
    }
    setIsConfirmed(true);
  }, []);
  return { isConfirmed, confirm };
}
