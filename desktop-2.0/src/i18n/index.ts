import { useAppStore } from "../stores/appStore";
import type { Locale } from "../stores/appStore";
import zh from "./zh.json";

const catalog = zh as Record<string, string>;

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Translate an English source string for the given locale; `{0}` args are substituted in order. */
export function translate(locale: Locale, text: string, ...args: (string | number)[]): string {
  const decoded = decodeEntities(text);
  let out = locale === "zh" ? catalog[text] ?? catalog[decoded] ?? decoded : decoded;
  for (let i = 0; i < args.length; i += 1) {
    out = out.split(`{${i}}`).join(String(args[i]));
  }
  return out;
}

/**
 * Translate with the active UI locale. The whole app reloads when the locale
 * changes, so module-level constants can safely call `t()` too.
 */
export function t(text: string, ...args: (string | number)[]): string {
  return translate(useAppStore.getState().locale, text, ...args);
}

/** Current UI locale (read outside React render; the app reloads when locale changes). */
export function getLocale(): Locale {
  return useAppStore.getState().locale;
}

/** Localized "<count> <noun>" using dictionary entries `{0} <singular>` / `{0} <plural>`. */
export function tCount(count: number, singular: string, plural?: string): string {
  return t(count === 1 ? `{0} ${singular}` : `{0} ${plural ?? `${singular}s`}`, count);
}
