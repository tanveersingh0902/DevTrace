/** Display formatting shared by every page. Values come from the API unchanged; only their presentation differs. */

const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600], ["month", 30 * 24 * 3600], ["week", 7 * 24 * 3600], ["day", 24 * 3600], ["hour", 3600], ["minute", 60]
];
const relativeFormat = typeof Intl !== "undefined" && "RelativeTimeFormat" in Intl
  ? new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }) : undefined;

/** "3 minutes ago", "yesterday". Falls back to the locale date when Intl.RelativeTimeFormat is unavailable. */
export function relativeTime(value: string | null | undefined, now = Date.now()): string {
  if (!value) return "—";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "—";
  const seconds = Math.round((time - now) / 1000);
  if (!relativeFormat) return new Date(value).toLocaleDateString();
  if (Math.abs(seconds) < 45) return "just now";
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return relativeFormat.format(Math.round(seconds / 60) || (seconds < 0 ? -1 : 1), "minute");
}

/** Absolute local timestamp, used as the title/tooltip of every relative time. */
export const absoluteTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : "—";

/** Compact integer formatting for metric tiles: 1,234 / 12.3k. */
export function compactNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) < 10_000) return value.toLocaleString();
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** Two initials for an avatar. Control characters are already rejected for display names at registration. */
export function initials(name: string | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts.at(-1)![0] : "")).toUpperCase();
}
