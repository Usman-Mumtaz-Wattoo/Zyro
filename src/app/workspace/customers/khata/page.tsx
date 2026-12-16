import Link from "next/link";
import { Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { CustomerTabs } from "@/features/customers/customer-tabs";
import { formatMoney } from "@/lib/money/calculate";
import { getPageWindow, PAGE_SIZE } from "@/lib/page-window";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { singleValueParams } from "@/lib/query-params";

type KhataBalance = { customer_id: string; full_name: string; balance_minor: string };

export default async function KhataPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("sales.read");
  const params = singleValueParams(await searchParams);
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.page ?? "1", 10) || 1));
  const { data, error } = await client.rpc("customer_khata_balances", {
    p_org: organizationId, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE,
  });
  if (error) throw new Error("Unable to load Khata balances");
  const { items, hasNextPage } = getPageWindow((data ?? []) as KhataBalance[]);

  return <main className="workspace workspace-panel">
    <PageHeader icon={Wallet} title="Khata" description="Outstanding customer balances." />
    <CustomerTabs selected="/workspace/customers/khata" />
    {items.length > 0 ? <div className="table-wrap"><table>
      <thead><tr><th scope="col">Customer name</th><th scope="col">Remaining Khata</th></tr></thead>
      <tbody>{items.map(customer => <tr key={customer.customer_id}>
        <td><Link prefetch={false} href={`/workspace/customers/${customer.customer_id}`}>{customer.full_name}</Link></td>
        <td>{formatMoney(BigInt(customer.balance_minor))}</td>
      </tr>)}</tbody>
    </table></div> : <p className="empty-state">{page === 1 ? "No customers have an outstanding Khata balance." : "No balances on this page."}</p>}
    {(page > 1 || hasNextPage) && <nav className="pagination" aria-label="Khata pages">
      {page > 1 && <Link prefetch={false} href={`?page=${page - 1}`}>Previous</Link>}
      <span>Page {page}</span>
      {hasNextPage && <Link prefetch={false} href={`?page=${page + 1}`}>Next</Link>}
    </nav>}
  </main>;
}
