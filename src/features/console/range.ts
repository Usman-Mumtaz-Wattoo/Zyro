import type { Params } from "./data";
import { dateParam, param } from "./data";

export const RANGES = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 } as const;
export type RangeKey = keyof typeof RANGES | "custom";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Resolves ?range= / ?from=&to= into an inclusive date window and a sensible bucket size. */
export function resolveRange(sp: Params, fallback: keyof typeof RANGES = "30d") {
  const key = (param(sp, "range", ["7d", "30d", "90d", "12m", "custom"]) ?? fallback) as RangeKey;
  const today = new Date();
  let from: string, to: string;
  if (key === "custom") {
    const f = dateParam(sp, "from"), t = dateParam(sp, "to");
    to = t ?? iso(today);
    from = f && f <= to ? f : iso(new Date(Date.parse(to) - 29 * 864e5));
    if (Date.parse(to) - Date.parse(from) > 1095 * 864e5) from = iso(new Date(Date.parse(to) - 1095 * 864e5));
  } else {
    to = iso(today);
    from = iso(new Date(today.getTime() - (RANGES[key] - 1) * 864e5));
  }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const bucket: "day" | "week" | "month" = days <= 45 ? "day" : days <= 180 ? "week" : "month";
  return { key, from, to, days, bucket };
}

export function bucketLabel(value: string, bucket: "day" | "week" | "month") {
  const d = new Date(value + "T00:00:00Z");
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...(bucket === "month" ? { month: "short", year: "2-digit" } : { day: "2-digit", month: "short" }) }).format(d);
}
