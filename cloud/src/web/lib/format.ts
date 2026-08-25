import type { Lang, Strings } from "./i18n";
import { locale } from "./i18n";

/** "3 minuty i 12 sekund temu" — the phrasing the old panel used, kept. */
export function relativeTime(deltaMs: number, s: Strings): string {
  const seconds = Math.max(0, Math.round(deltaMs / 1000));
  if (seconds < 5) return s.justNow;
  if (seconds < 60) return s.ago(s.seconds(seconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds % 60;
    return s.ago(rest === 0 ? s.minutes(minutes) : `${s.minutes(minutes)} ${rest}s`);
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    const rest = minutes % 60;
    return s.ago(rest === 0 ? s.hours(hours) : `${s.hours(hours)} ${rest} ${s.minutesShort}`);
  }
  return s.ago(s.days(Math.floor(hours / 24)));
}

/** Compact duration for the stat tiles: "2 godz. 14 min". */
export function duration(seconds: number, s: Strings): string {
  if (seconds <= 0) return `0 ${s.minutesShort}`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  if (hours === 0) return `${minutes} ${s.minutesShort}`;
  if (minutes === 0) return `${hours} ${s.hoursShort}`;
  return `${hours} ${s.hoursShort} ${minutes} ${s.minutesShort}`;
}

/** Locale-aware, so Polish gets its decimal comma. */
export function temperature(value: number | null | undefined, lang: Lang, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "––";
  return new Intl.NumberFormat(locale(lang), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** Same, with an explicit sign — used for the furnace-minus-boiler delta. */
export function signedTemperature(value: number | null | undefined, lang: Lang): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "––";
  return new Intl.NumberFormat(locale(lang), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(value);
}

export function clockTime(ts: number, lang: Lang): string {
  return new Date(ts).toLocaleTimeString(locale(lang), { hour: "2-digit", minute: "2-digit" });
}

export function dateTime(ts: number, lang: Lang): string {
  return new Date(ts).toLocaleString(locale(lang), {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Axis labels: hour-of-day for short spans, day + hour once the span is long. */
export function axisLabel(ts: number, spanMs: number, lang: Lang): string {
  const d = new Date(ts);
  if (spanMs <= 36 * 3600_000) {
    return d.toLocaleTimeString(locale(lang), { hour: "2-digit", minute: "2-digit" });
  }
  if (spanMs <= 8 * 24 * 3600_000) {
    return d.toLocaleString(locale(lang), { weekday: "short", hour: "2-digit" });
  }
  return d.toLocaleDateString(locale(lang), { day: "2-digit", month: "2-digit" });
}
