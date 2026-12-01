import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatMoney } from "@/lib/money/calculate";
import { RANGES, cleanId, readInsights, resolveRange, type Insights } from "./insights";
import styles from "./insights.module.css";

const money = (v: number | string) => formatMoney(BigInt(v));
const n = (v: number | string | undefined) => Number(v ?? 0);

function Bars({ rows, empty }: { rows: { name: string; total_minor: number | string; sub?: string }[]; empty: string }) {
  if (!rows.length) return <p className={styles.empty}>{empty}</p>;
  const max = Math.max(...rows.map(r => n(r.total_minor)), 1);
  return <ul className={styles.bars}>{rows.map(r => <li key={r.name}>
    <div><span title={r.name}>{r.name}{r.sub ? <small> · {r.sub}</small> : null}</span><b>{money(r.total_minor)}</b></div>
    <div className={styles.track}><div className={styles.fill} style={{ width: `${Math.max(2, (n(r.total_minor) / max) * 100)}%` }} /></div></li>)}</ul>;
}

function Trend({ data }: { data: Insights["by_day"] }) {
  const max = Math.max(...data.map(d => n(d.total_minor)), 1);
  const w = 600, h = 150, gap = 3, bw = Math.max(2, w / data.length - gap);
  if (data.every(d => n(d.total_minor) === 0)) return <p className={styles.empty}>No sales in this period.</p>;
  return <><svg className={styles.chart} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Sales per day">
    {data.map((d, i) => { const bh = Math.max(1, (n(d.total_minor) / max) * (h - 6)); return <rect key={d.day} x={i * (bw + gap)} y={h - bh} width={bw} height={bh} rx="2"><title>{d.day}: {money(d.total_minor)} · {d.orders} orders</title></rect>; })}
  </svg><div className={styles.axis}><span>{data[0].day}</span><span>Peak {money(max)}</span><span>{data[data.length - 1].day}</span></div></>;
}

export async function InsightsPanel({ client, organizationId, params }: { client: SupabaseClient; organizationId: string; params: { range?: string; branch?: string; category?: string } }) {
  const { range, from, to } = resolveRange(params.range);
  const branchId = cleanId(params.branch), categoryId = cleanId(params.category);
  const [branches, categories, data] = await Promise.all([
    client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name"),
    client.from("categories").select("id,name").eq("organization_id", organizationId).order("name"),
    readInsights(client, organizationId, branchId, categoryId, from, to),
  ]);
  if (!data) return null;
  const qs = (r: string) => { const p = new URLSearchParams(); p.set("range", r); if (branchId) p.set("branch", branchId); if (categoryId) p.set("category", categoryId); return `?${p}`; };
  const prev = n(data.previous_sales_minor), cur = n(data.sales_minor);
  const delta = prev > 0 ? ((cur - prev) / prev) * 100 : null;
  const aov = data.orders > 0 ? BigInt(data.sales_minor) / BigInt(data.orders) : BigInt(0);
  const margin = data.estimated_gross_profit_minor !== undefined && n(data.item_revenue_minor) > 0 ? (n(data.estimated_gross_profit_minor) / n(data.item_revenue_minor)) * 100 : null;
  return <section className={styles.wrap} aria-label="Business insights">
    <form className={styles.filters} method="get">
      <div className={styles.ranges} role="group" aria-label="Period">{RANGES.map(r => <Link key={r.key} href={qs(r.key)} aria-current={r.key === range.key}>{r.label}</Link>)}</div>
      <input type="hidden" name="range" value={range.key} />
      {(branches.data?.length ?? 0) > 1 && <label>Branch<select name="branch" defaultValue={branchId ?? ""}><option value="">All branches</option>{branches.data!.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
      {(categories.data?.length ?? 0) > 0 && <label>Category<select name="category" defaultValue={categoryId ?? ""}><option value="">All categories</option>{categories.data!.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <button className="button secondary">Apply</button>
    </form>
    <div className={styles.kpis}>
      <div className={styles.kpi}><span>Sales</span><strong>{money(data.sales_minor)}</strong>
        <small className={delta === null ? "" : delta >= 0 ? styles.up : styles.down}>{delta === null ? "No earlier period to compare" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta).toFixed(1)}% vs previous period`}</small></div>
      <div className={styles.kpi}><span>Orders</span><strong>{data.orders}</strong><small>{data.previous_orders} in previous period</small></div>
      <div className={styles.kpi}><span>Average order</span><strong>{money(aov.toString())}</strong><small>Sales ÷ orders</small></div>
      <div className={styles.kpi}><span>Refunds</span><strong>{money(data.refunds_minor)}</strong><small>Issued in this period</small></div>
      {data.estimated_gross_profit_minor !== undefined && <div className={styles.kpi}><span>Est. gross profit</span><strong>{money(data.estimated_gross_profit_minor)}</strong>
        <small>{margin === null ? "No item sales" : `${margin.toFixed(1)}% margin · uses current cost price`}</small></div>}
    </div>
    <div className={styles.row}>
      <div className={styles.card}><h2>Sales trend<small>{from} to {to}</small></h2><Trend data={data.by_day} /></div>
      <div className={styles.card}><h2>Branch comparison<small>{data.by_branch.length} branch{data.by_branch.length === 1 ? "" : "es"}</small></h2>
        <Bars rows={data.by_branch.map(b => ({ name: b.name, total_minor: b.total_minor, sub: `${n(b.orders)} orders` }))} empty="No branches to compare." /></div>
    </div>
    <div className={styles.row3}>
      <div className={styles.card}><h2>Top products<small>by revenue</small></h2><Bars rows={data.top_products.map(p => ({ name: p.name, total_minor: p.total_minor, sub: `${n(p.units)} sold` }))} empty="No products sold in this period." /></div>
      <div className={styles.card}><h2>Sales by category</h2><Bars rows={data.by_category.map(c => ({ name: c.name, total_minor: c.total_minor, sub: `${n(c.units)} units` }))} empty="No category sales in this period." /></div>
      <div className={styles.card}><h2>Payment methods</h2><Bars rows={data.by_payment.map(p => ({ name: p.name, total_minor: p.total_minor, sub: `${n(p.orders)} orders` }))} empty="No payments in this period." />
        {categoryId && <p className={styles.note}>Category filter applies to products, categories and profit, not to order totals.</p>}</div>
    </div>
  </section>;
}
