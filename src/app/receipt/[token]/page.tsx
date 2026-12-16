import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money/calculate";
import { formatInvoiceNumber } from "@/features/sales/invoice-label";

export const metadata = { title: "Shared receipt", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

type Receipt = { store: string; branch: string; number: number; total_minor: string; created_at: string; items: { name: string; qty: number; total_minor: string }[] };

export default async function SharedReceipt({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!z.uuid().safeParse(token).success) notFound();
  const { data, error } = await (await createClient()).rpc("read_shared_receipt", { p_token: token });
  if (error || !data) notFound();
  const receipt = data as Receipt;
  return <main className="workspace"><article className="setup-card receipt">
    <header className="receipt-brand"><h1>{receipt.store}</h1><p>{receipt.branch}</p></header>
    <p>{formatInvoiceNumber(receipt.number)} · {new Date(receipt.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</p>
    <div className="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>
      {receipt.items.map((item, index) => <tr key={index}><td>{item.name}</td><td>{item.qty}</td><td>{formatMoney(BigInt(item.total_minor))}</td></tr>)}
    </tbody></table></div>
    <p className="receipt-grand">Total {formatMoney(BigInt(receipt.total_minor))}</p>
  </article></main>;
}
