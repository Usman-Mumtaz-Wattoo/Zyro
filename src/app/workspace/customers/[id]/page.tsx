import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Users } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { formatMoney } from "@/lib/money/calculate";
import { KhataPaymentForm } from "@/features/customers/khata-payment-form";

export default async function CustomerAccount({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { client, organizationId, can } = await requireWorkspace("sales.read");
  const [customer, ledger, branches] = await Promise.all([
    client.from("customers").select("full_name,phone,email").eq("organization_id", organizationId).eq("id", id).maybeSingle(),
    client.rpc("retail_customer_account", { p_org: organizationId, p_customer: id }),
    can("pos.sell") ? accessibleBranches(client, organizationId) : Promise.resolve([]),
  ]);
  if (!customer.data) notFound();
  const account = ledger.data as { balance_minor: string; points: number; entries: { sale_id: string | null; amount_minor: string; created_at: string }[] } | null;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/customers">Customers</Link>
    <PageHeader icon={Users} title={customer.data.full_name} description={[customer.data.phone, customer.data.email].filter(Boolean).join(" · ") || "Customer account"} />
    {!account || ledger.error ? <p role="alert">The customer ledger could not be loaded.</p> : <section className="setup-card">
      <h2>Khata balance due: {formatMoney(BigInt(account.balance_minor))}</h2><p>Loyalty points: {account.points}</p>
      {can("pos.sell") && <KhataPaymentForm customer={id} balanceMinor={account.balance_minor} branches={branches} />}
      <h3>Ledger activity</h3>
      {account.entries.length ? <div className="table-wrap"><table><thead><tr><th>Date</th><th>Activity</th><th>Amount</th></tr></thead><tbody>{account.entries.map((entry, index) => <tr key={index}>
        <td>{new Date(entry.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</td>
        <td>{entry.sale_id ? <Link prefetch={false} href={`/workspace/sales/${entry.sale_id}`}>Credit sale</Link> : "Cash payment received"}</td>
        <td>{formatMoney(BigInt(entry.amount_minor))}</td>
      </tr>)}</tbody></table></div> : <p>No Khata activity yet.</p>}
    </section>}
  </main>;
}
