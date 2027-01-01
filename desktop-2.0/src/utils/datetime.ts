import { getLocale } from "../i18n";

function intlLocale(): string {
  return getLocale() === "zh" ? "zh-CN" : "en-GB";
}

export function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

interface MonthDayOptions {
  year?: boolean;
  time?: boolean;
}

/** Locale-aware short date ("29 Dec 2026 15:36" / "2026年12月29日 15:36"). */
export function formatMonthDay(date: Date, options: MonthDayOptions = {}): string {
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  if (options.year) opts.year = "numeric";
  if (options.time) {
    opts.hour = "2-digit";
    opts.minute = "2-digit";
    opts.hour12 = false;
  }
  return new Intl.DateTimeFormat(intlLocale(), opts).format(date);
}
