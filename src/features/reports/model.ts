import { formatMoney } from "@/lib/money/calculate";
export { csvCell, csvEscape } from "./csv";
export { MONEY_KEYS } from "./csv";

export const GROUPS = [["day", "By day"], ["product", "By product"], ["payment", "By payment method"], ["cashier", "By cashier"], ["tax", "Tax summary"], ["profit", "Profit (cost roles)"]] as const;
export type Group = typeof GROUPS[number][0];
export const isGroup = (v: unknown): v is Group => GROUPS.some(([k]) => k === v);
import type { ReportRow } from "./csv";
export type { ReportRow };

import { MONEY_KEYS } from "./csv";
const COLUMNS: Record<Group, [string, string][]> = {
  profit: [["label", "Product"], ["sku", "SKU"], ["units", "Units"], ["revenue_minor", "Revenue (ex. tax)"], ["cost_minor", "Cost"], ["profit_minor", "Gross profit"], ["estimated", "Cost basis"]],
  day: [["label", "Date"], ["orders", "Orders"], ["subtotal_minor", "Subtotal"], ["discount_minor", "Discounts"], ["tax_minor", "Tax"], ["total_minor", "Sales total"], ["refunds_minor", "Refunds"]],
  product: [["label", "Product"], ["sku", "SKU"], ["orders", "Orders"], ["units", "Units"], ["total_minor", "Sales total"]],
  payment: [["label", "Payment method"], ["orders", "Orders"], ["tax_minor", "Tax"], ["total_minor", "Sales total"]],
  tax: [["label", "Tax rate"], ["orders", "Orders"], ["taxable_minor", "Taxable amount"], ["tax_minor", "Tax"], ["invoice_charge_minor", "Invoice charge"], ["total_minor", "Sales total"]],
  cashier: [["label", "Cashier"], ["orders", "Orders"], ["tax_minor", "Tax"], ["total_minor", "Sales total"]],
};
export const columnsFor = (g: Group) => COLUMNS[g];
export function cell(row: ReportRow, key: string): string {
  const v = row[key];
  if (v === null || v === undefined) return "";
  if (key === "estimated") return v ? "Estimated (current cost)" : "Recorded at sale";
  return MONEY_KEYS.has(key) ? formatMoney(BigInt(v)) : String(v);
}
