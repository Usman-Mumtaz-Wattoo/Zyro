const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

function isCalendarDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function parseSaleDateRange(fromInput?: string, toInput?: string) {
  const from = isCalendarDate(fromInput) ? fromInput : "";
  const to = isCalendarDate(toInput) ? toInput : "";
  return {
    from,
    to,
    invalidDate: (!!fromInput && !from) || (!!toInput && !to),
    invalidOrder: !!from && !!to && from > to,
  };
}

function pktMidnightAsUtc(value: string): Date {
  if (!isCalendarDate(value)) throw new RangeError("Expected a valid YYYY-MM-DD date");
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) - PKT_OFFSET_MS);
}

export function pakistanDayStart(value: string): string {
  return pktMidnightAsUtc(value).toISOString();
}

export function pakistanDayAfterStart(value: string): string {
  if (!isCalendarDate(value)) throw new RangeError("Expected a valid YYYY-MM-DD date");
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1) - PKT_OFFSET_MS).toISOString();
}
