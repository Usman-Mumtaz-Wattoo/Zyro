export type ReportRow = Record<string, string | number | null>;
export const MONEY_KEYS = new Set(["subtotal_minor", "discount_minor", "tax_minor", "total_minor", "refunds_minor", "taxable_minor", "invoice_charge_minor", "revenue_minor", "cost_minor", "profit_minor"]);

/** Plain amounts for spreadsheets: rupees with two decimals and no currency text. */
export function csvCell(row: ReportRow, key: string): string {
  const v = row[key];
  if (v === null || v === undefined) return "";
  if (key === "estimated") return v ? "Estimated (current cost)" : "Recorded at sale";
  if (MONEY_KEYS.has(key)) { const n = BigInt(v); return `${n / 100n}.${(n % 100n).toString().padStart(2, "0")}`; }
  return String(v);
}
/** Quotes a value for CSV and neutralises spreadsheet formulas in text a customer or cashier could influence. */
export function csvEscape(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
