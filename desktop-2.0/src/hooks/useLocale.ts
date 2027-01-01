import { useCallback } from "react";
import { useAppStore, type Locale } from "../stores";

/** Current UI language (English / 简体中文), persisted in app preferences. */
export function useLocale() {
  const locale = useAppStore((state) => state.locale);
  const setLocale = useAppStore((state) => state.setLocale);
  return { locale, setLocale: useCallback((next: Locale) => setLocale(next), [setLocale]) };
}
