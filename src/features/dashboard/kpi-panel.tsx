import type { SupabaseClient } from "@supabase/supabase-js";
import { formatMoney } from "@/lib/money/calculate";
import { resolveActiveBranch } from "@/lib/branch";
import { chooseBranch } from "@/features/branches/actions";
import { StatCard } from "@/components/ui/page";

type Kpis = Partial<{ sales_minor: number | string; orders: number; average_order_minor: number | string; refunds_minor: number | string; expenses_minor: number | string;
  open_registers: number; out_of_stock: number; low_stock: number; pending_approvals: number; staff_on_shift: number }>;
const money = (v: number | string) => formatMoney(BigInt(v));

/** Today's operating picture for the chosen branch (or all accessible branches). Each figure is server-filtered by permission. */
export async function KpiPanel({ client, organizationId }: { client: SupabaseClient; organizationId: string }) {
  const { branches, active } = await resolveActiveBranch(client, organizationId);
  const { data, error } = await client.rpc("dashboard_kpis", { p_organization_id: organizationId, p_branch_id: active?.id ?? null });
  if (error) return null;
  const k = data as Kpis;
  const cards: [string, string | number, string?][] = [];
  if (k.sales_minor !== undefined) cards.push(["Sales today", money(k.sales_minor)], ["Orders today", k.orders ?? 0], ["Average order", money(k.average_order_minor ?? 0)]);
  if (k.refunds_minor !== undefined) cards.push(["Refunds today", money(k.refunds_minor)], ["Expenses today", money(k.expenses_minor ?? 0)]);
  if (k.open_registers !== undefined) cards.push(["Open registers", k.open_registers]);
  if (k.out_of_stock !== undefined) cards.push(["Out of stock", k.out_of_stock], ["Low stock", k.low_stock ?? 0]);
  if (k.pending_approvals !== undefined) cards.push(["Orders awaiting approval", k.pending_approvals]);
  if (k.staff_on_shift !== undefined) cards.push(["Staff on shift", k.staff_on_shift]);
  if (!cards.length) return null;
  return <section aria-label="Today at a glance">
    {branches.length > 1 && <form action={chooseBranch} className="search-bar">
      <label>Showing<select name="branchId" defaultValue={active?.id ?? ""}><option value="">All my branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <button className="button secondary">Switch</button></form>}
    <div className="metric-grid">{cards.map(([label, value]) => <StatCard key={label} label={label} value={value} />)}</div>
  </section>;
}
