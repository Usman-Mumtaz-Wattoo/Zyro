import type { SupabaseClient } from "@supabase/supabase-js";

export type RangeKey = "today" | "7d" | "30d" | "90d";
export const RANGES: readonly { key: RangeKey; label: string; days: number }[] = [
  { key: "today", label: "Today", days: 1 }, { key: "7d", label: "7 days", days: 7 }, { key: "30d", label: "30 days", days: 30 }, { key: "90d", label: "90 days", days: 90 },
];
type Row = { name: string; total_minor: number | string; units?: number | string; orders?: number | string };
export type Insights = {
  from: string; to: string; sales_minor: number | string; orders: number; previous_sales_minor: number | string; previous_orders: number; refunds_minor: number | string; cost_visible: boolean;
  by_day: { day: string; total_minor: number | string; orders: number }[]; by_branch: Row[]; by_category: Row[]; top_products: Row[]; by_payment: Row[];
  item_revenue_minor?: number | string; estimated_cost_minor?: number | string; estimated_gross_profit_minor?: number | string;
};

const karachiDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d);
export function resolveRange(raw: string | undefined) {
  const range = RANGES.find(r => r.key === raw) ?? RANGES[1];
  const to = new Date(); const from = new Date(to); from.setDate(from.getDate() - (range.days - 1));
  return { range, from: karachiDay(from), to: karachiDay(to) };
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const cleanId = (v: string | undefined) => (v && UUID.test(v) ? v : null);

export async function readInsights(client: SupabaseClient, organizationId: string, branchId: string | null, categoryId: string | null, from: string, to: string): Promise<Insights | null> {
  const { data, error } = await client.rpc("dashboard_insights", { p_organization_id: organizationId, p_branch_id: branchId, p_category_id: categoryId, p_from: from, p_to: to });
  return error ? null : (data as Insights);
}
