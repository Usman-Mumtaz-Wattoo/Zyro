// Formatting helpers shared by server and client console components.
export const TZ = "Asia/Karachi";

export function money(minor: number | string | bigint | null | undefined, currency = "PKR", opts: { compact?: boolean } = {}) {
  if (minor === null || minor === undefined || minor === "") return "—";
  const value = Number(minor) / 100;
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-PK", {
    style: "currency", currency, currencyDisplay: "code",
    notation: opts.compact && Math.abs(value) >= 100000 ? "compact" : "standard",
    minimumFractionDigits: opts.compact ? 0 : 2, maximumFractionDigits: opts.compact ? 1 : 2,
  }).format(value).replace(/ /g, " ");
}

export function count(value: number | string | null | undefined) {
  if (value === null || value === undefined) return "—";
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat("en-PK").format(n) : "—";
}

export function percent(value: number | string | null | undefined, digits = 1) {
  if (value === null || value === undefined) return "—";
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toFixed(digits)}%` : "—";
}

export function date(value: string | null | undefined, withTime = false) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) }).format(d);
}

export function relative(value: string | null | undefined, now: number) {
  if (!value) return "—";
  const diff = new Date(value).getTime() - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536e6], ["month", 2592e6], ["week", 6048e5], ["day", 864e5], ["hour", 36e5], ["minute", 6e4]];
  for (const [unit, ms] of units) if (abs >= ms) return rtf.format(Math.round(diff / ms), unit);
  return "just now";
}

export function daysUntil(value: string | null | undefined, now: number) {
  if (!value) return null;
  return Math.ceil((new Date(value).getTime() - now) / 864e5);
}

export function title(value: string | null | undefined) {
  if (!value) return "—";
  return value.toLowerCase().replaceAll("_", " ").replace(/^\w/, c => c.toUpperCase());
}

export function eventLabel(event: string) {
  return event.replaceAll("_", " ").replace(/\./g, " · ");
}

export function initials(name: string | null | undefined) {
  if (!name) return "?";
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function shortId(id: string | null | undefined) {
  return id ? id.slice(0, 8) : "—";
}

export type Tone = "green" | "blue" | "amber" | "orange" | "red" | "gray" | "indigo";
const tones: Record<string, Tone> = {
  ACTIVE: "green", PAID: "green", SUCCEEDED: "green", CONFIRMED: "green", PUBLISHED: "green", ENABLED: "green",
  TRIALING: "blue", TRIAL: "blue", ISSUED: "blue", PROCESSING: "blue", OPEN: "blue",
  PENDING: "amber", DRAFT: "gray", PARTIALLY_PAID: "amber", UNCONFIRMED: "amber", PAUSED: "amber", PARTIALLY_REFUNDED: "amber",
  PAST_DUE: "orange", OVERDUE: "orange",
  SUSPENDED: "red", FAILED: "red", ARCHIVED: "gray",
  CANCELLED: "gray", EXPIRED: "gray", VOID: "gray", REFUNDED: "gray", NONE: "gray", NOT_REQUIRED: "gray", HIDDEN: "gray", UNPUBLISHED: "gray",
  FREE: "indigo",
};
export function toneFor(status: string | null | undefined): Tone { return tones[status ?? ""] ?? "gray"; }

export const statusLabel: Record<string, string> = {
  TRIALING: "Trial", PAST_DUE: "Past due", PARTIALLY_PAID: "Partially paid", PARTIALLY_REFUNDED: "Partially refunded",
  NOT_REQUIRED: "Not required", NONE: "No invoice",
};
export function labelFor(status: string | null | undefined) { return status ? statusLabel[status] ?? title(status) : "—"; }

/** Parses a decimal major-unit amount ("1,250.50") into integer minor units without floating point. */
export function parseMajor(input: string): bigint | null {
  const value = input.replaceAll(",", "").trim();
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, frac = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
}

export function minorToMajorInput(minor: number | string | null | undefined) {
  if (minor === null || minor === undefined || minor === "") return "";
  const n = BigInt(String(minor));
  const sign = n < 0n ? "-" : "";
  const abs = n < 0n ? -n : n;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}
