import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { Ticket } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PageHeader } from "@/components/ui/page";
import { formatMoney } from "@/lib/money/calculate";
import { saveCoupon } from "./actions";

type Coupon = { id: string; code: string; description: string | null; kind: "percent" | "fixed"; value: number; min_subtotal_minor: number; max_discount_minor: number | null; starts_on: string | null; ends_on: string | null; max_redemptions: number | null; active: boolean; redeemed: number; discount_given_minor: number };
const money = (n: number) => formatMoney(BigInt(n));
const plain = (n: number) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
const terms = (c: Coupon) => (c.kind === "percent" ? `${c.value / 100}% off` : `${money(c.value)} off`) + (c.min_subtotal_minor ? ` · min ${money(c.min_subtotal_minor)}` : "") + (c.max_discount_minor ? ` · max ${money(c.max_discount_minor)}` : "");

function CouponFields({ c }: { c?: Coupon }) {
  return <>
    {c && <input type="hidden" name="id" value={c.id} />}
    <label>Code<input name="code" required minLength={3} maxLength={30} defaultValue={c?.code} readOnly={!!c} placeholder="EID10" style={{ textTransform: "uppercase" }} /></label>
    <label>Description<input name="description" maxLength={120} defaultValue={c?.description ?? ""} placeholder="Shown to staff only" /></label>
    <label>Type<select name="kind" defaultValue={c?.kind ?? "percent"}><option value="percent">Percent off</option><option value="fixed">Fixed amount (PKR)</option></select></label>
    <label>Value (% or PKR)<input name="value" required inputMode="decimal" defaultValue={c ? (c.kind === "percent" ? String(c.value / 100) : plain(c.value)) : ""} placeholder="10" /></label>
    <label>Minimum subtotal (PKR)<input name="minSubtotal" inputMode="decimal" defaultValue={c?.min_subtotal_minor ? plain(c.min_subtotal_minor) : ""} placeholder="Optional" /></label>
    <label>Maximum discount (PKR)<input name="maxDiscount" inputMode="decimal" defaultValue={c?.max_discount_minor ? plain(c.max_discount_minor) : ""} placeholder="Optional" /></label>
    <label>Starts<input type="date" name="startsOn" defaultValue={c?.starts_on ?? ""} /></label>
    <label>Ends<input type="date" name="endsOn" defaultValue={c?.ends_on ?? ""} /></label>
    <label>Redemption limit<input name="maxRedemptions" inputMode="numeric" defaultValue={c?.max_redemptions ?? ""} placeholder="Unlimited" /></label>
    <label>Status<select name="active" defaultValue={c?.active === false ? "false" : "true"}><option value="true">Active</option><option value="false">Paused</option></select></label>
  </>;
}

export default async function MarketingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const q = singleValueParams(await searchParams);
  const { data, error } = await client.rpc("coupon_list", { p_organization_id: organizationId });
  if (error) throw new Error("Unable to load coupons");
  const coupons = (data ?? []) as Coupon[];
  const given = coupons.reduce((n, c) => n + Number(c.discount_given_minor), 0), redeemed = coupons.reduce((n, c) => n + Number(c.redeemed), 0);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Ticket} title="Coupons & promotions" description="Create discount codes cashiers can apply at the POS. Limits and dates are enforced by the database at checkout." />
    {q.saved && <p role="status" className="small-note">{q.saved}</p>}{q.error && <p role="alert" className="error">{q.error}</p>}
    <div className="metric-grid"><div className="metric-card"><span>Coupons</span><strong>{coupons.length}</strong></div><div className="metric-card"><span>Redemptions</span><strong>{redeemed}</strong></div><div className="metric-card"><span>Discount given</span><strong>{money(given)}</strong></div></div>
    <section className="setup-card"><h2>New coupon</h2><form action={saveCoupon} className="form-grid"><CouponFields /><button className="button">Create coupon</button></form></section>
    <div className="table-wrap"><table><thead><tr><th>Code</th><th>Terms</th><th>Valid</th><th>Used</th><th>Discount given</th><th>Status</th><th></th></tr></thead><tbody>
      {coupons.map(c => <tr key={c.id}><td><strong>{c.code}</strong><small className="receipt-sku">{c.description}</small></td><td>{terms(c)}</td><td>{c.starts_on ?? "Any"} → {c.ends_on ?? "No end"}</td>
        <td>{c.redeemed}{c.max_redemptions ? ` / ${c.max_redemptions}` : ""}</td><td>{money(c.discount_given_minor)}</td><td>{c.active ? "Active" : "Paused"}</td>
        <td><details><summary>Edit</summary><form action={saveCoupon} className="form-grid"><CouponFields c={c} /><button className="button secondary">Save changes</button></form></details></td></tr>)}
    </tbody></table>{!coupons.length && <p className="empty-state">No coupons yet.</p>}</div>
    <p className="small-note">Coupons apply to the subtotal after item discounts. Redeemed coupons are recorded permanently with each sale. SMS, WhatsApp and email campaigns are not available: no messaging provider is configured.</p>
  </main>;
}
