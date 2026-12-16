import { singleValueParams } from "@/lib/query-params";
import { formatInvoiceNumber } from "@/features/sales/invoice-label";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { formatMoney } from "@/lib/money/calculate";
import { PrintButton } from "@/features/sales/print-button";
import { RefundForm } from "@/features/sales/refund-form";

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId, can } = await requireWorkspace("sales.read");
  const { id } = await params;
  const completed = (singleValueParams(await searchParams)).completed === "1";
  if (!z.uuid().safeParse(id).success) notFound();
  const { data: sale, error } = await client.from("sales")
    .select("id,branch_id,customer_id,cashier_id,invoice_number,payment_method,status,subtotal_minor,discount_minor,tax_basis_points,tax_minor,fbr_tax_minor,pra_tax_minor,pra_tax_basis_points,fbr_enabled_snapshot,pra_enabled_snapshot,invoice_charge_minor,invoice_charge_authority,total_minor,currency,created_at")
    .eq("organization_id", organizationId).eq("id", id).maybeSingle();
  if (error) throw new Error("Unable to load invoice");
  if (!sale) notFound();

  const [linesResult, paymentResult, branchResult, orgResult, refundsResult, itemDiscResult, exchangedFromResult, receiptSettings] = await Promise.all([
    client.from("sale_items").select("id,product_name,sku,quantity,unit_price_minor,line_total_minor").eq("organization_id", organizationId).eq("sale_id", id),
    client.from("payments").select("method,amount_minor,cash_received_minor,change_minor").eq("organization_id", organizationId).eq("sale_id", id).order("method"),
    client.from("branches").select("name").eq("organization_id", organizationId).eq("id", sale.branch_id).single(),
    client.from("organizations").select("name").eq("id", organizationId).single(),
    client.from("refunds").select("id,amount_minor,method,reason,created_at").eq("organization_id", organizationId).eq("sale_id", id).order("created_at", { ascending: false }),
    client.from("sale_item_discounts").select("sale_item_id,discount_minor").eq("organization_id", organizationId).eq("sale_id", id),
    client.from("sale_exchanges").select("refund_id").eq("organization_id", organizationId).eq("new_sale_id", id).maybeSingle(),
    client.from("store_receipt_settings").select("logo_url,receipt_header,receipt_footer,ntn,strn").eq("organization_id", organizationId).maybeSingle(),
  ]);
  if (linesResult.error || paymentResult.error || branchResult.error || orgResult.error || refundsResult.error || itemDiscResult.error || exchangedFromResult.error) throw new Error("Unable to load receipt details");

  const refundIds = (refundsResult.data ?? []).map(refund => refund.id);
  const [refundItems, exchangesResult] = refundIds.length ? await Promise.all([
    client.from("refund_items").select("sale_item_id,quantity")
      .eq("organization_id", organizationId).eq("branch_id", sale.branch_id).in("refund_id", refundIds),
    client.from("sale_exchanges").select("refund_id,new_sale_id")
      .eq("organization_id", organizationId).in("refund_id", refundIds),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  if (refundItems.error || exchangesResult.error) throw new Error("Unable to load invoice returns and exchanges");
  const returnedByItem = new Map<string, number>();
  for (const item of refundItems.data ?? []) returnedByItem.set(item.sale_item_id, (returnedByItem.get(item.sale_item_id) ?? 0) + Number(item.quantity));
  const returnLines = (linesResult.data ?? []).map(line => ({
    id: line.id, name: line.product_name, sold: Number(line.quantity),
    remaining: Math.max(0, Number(line.quantity) - (returnedByItem.get(line.id) ?? 0)),
  }));
  const customerResult = sale.customer_id ? await client.from("customers").select("full_name,phone").eq("organization_id", organizationId).eq("id", sale.customer_id).maybeSingle() : { data: null, error: null };
  const fiscal = await client.from("tax_authority_submissions").select("authority,status,external_invoice_reference").eq("organization_id", organizationId).eq("branch_id", sale.branch_id).eq("sale_id", id);
  if (customerResult.error || fiscal.error) throw new Error("Unable to load invoice references");
  const cashier = await client.rpc("invoice_cashier_name", { p_organization_id: organizationId, p_sale_id: id });
  if (cashier.error) throw new Error("Unable to load cashier name");
  const payments = paymentResult.data ?? [];
  const itemDisc = new Map((itemDiscResult.data ?? []).map(d => [d.sale_item_id, Number(d.discount_minor)]));
  const exchanged = new Set((exchangesResult.data ?? []).map(e => e.refund_id));
  const invoiceLabel = formatInvoiceNumber(sale.invoice_number);
  const money = (value: number) => formatMoney(BigInt(value));
  const branding = receiptSettings.data;
  const isCredit = sale.payment_method === "credit";
  const shareItems = (linesResult.data ?? []).slice(0, 20).map(line => `${line.quantity} × ${line.product_name}: ${money(line.line_total_minor)}`);
  if ((linesResult.data?.length ?? 0) > shareItems.length) shareItems.push("See the receipt for all items.");
  const shareMessage = [orgResult.data.name, invoiceLabel, ...shareItems, `Total: ${money(sale.total_minor)}`, ...(isCredit ? ["Payment: Khata"] : [])].join("\n");

  return <main className="workspace">
    <Link className="eyebrow no-print" href="/workspace/sales">← SALES HISTORY</Link>
    {completed && <div className="no-print sale-completed-heading" role="status"><h1>Sale completed</h1><p>{isCredit ? "Balance added to the customer’s Khata." : "Payment recorded. Your finalized invoice is ready to print."}</p></div>}
    <article className="receipt setup-card">
      <header className="receipt-brand">{branding?.logo_url && <Image unoptimized src={branding.logo_url} alt="" width={120} height={56} style={{ objectFit: "contain", margin: "0 auto" }} />}<h1>{orgResult.data.name}</h1><p>{branchResult.data.name}</p>
        {branding?.receipt_header && <p style={{ whiteSpace: "pre-line" }}>{branding.receipt_header}</p>}
        {branding?.ntn && <p>NTN {branding.ntn}</p>}{branding?.strn && <p>STRN {branding.strn}</p>}
        <span className="receipt-document-title">CUSTOMER INVOICE</span></header>
      <dl className="receipt-details">
        <div><dt>Invoice number</dt><dd>{invoiceLabel}</dd></div>
        <div><dt>Date / time</dt><dd>{new Date(sale.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" })} PKT</dd></div>
        <div><dt>Cashier</dt><dd>{cashier.data}</dd></div>
        <div><dt>Customer</dt><dd>{customerResult.data?.full_name ?? "Walk-in customer"}{customerResult.data?.phone && <small>{customerResult.data.phone}</small>}</dd></div>
        {sale.status !== "completed" && <div><dt>Status</dt><dd>{sale.status}</dd></div>}
      </dl>
      <div className="table-wrap"><table><thead><tr><th style={{ width: "40%" }}>Item</th><th style={{ width: "10%" }}>Qty</th><th style={{ width: "25%" }}>Unit price</th><th style={{ width: "25%" }}>Amount</th></tr></thead><tbody>{linesResult.data?.map(line => <tr key={line.id}><td>{line.product_name}<small className="receipt-sku">{line.sku}</small></td><td>{line.quantity}</td><td>{money(line.unit_price_minor)}</td><td>{money(line.line_total_minor)}{itemDisc.has(line.id) && <small className="receipt-sku">Item discount -{money(itemDisc.get(line.id)!)}</small>}</td></tr>)}</tbody></table></div>
      <div className="receipt-totals"><p><span>Subtotal</span><strong>{money(sale.subtotal_minor)}</strong></p><p><span>Discount</span><strong>-{money(sale.discount_minor)}</strong></p>{sale.fbr_enabled_snapshot && <p><span>FBR goods tax ({Number(sale.tax_basis_points) / 100}%)</span><strong>{money(sale.fbr_tax_minor)}</strong></p>}{sale.pra_enabled_snapshot && <><p><span>PRA services tax ({Number(sale.pra_tax_basis_points) / 100}%)</span><strong>{money(sale.pra_tax_minor)}</strong></p></>}{sale.invoice_charge_minor > 0 && <p><span>{sale.invoice_charge_authority === "FBR" ? "FBR POS service fee" : "Legacy invoice charge (original PRA attribution)"}</span><strong>{money(sale.invoice_charge_minor)}</strong></p>}<p className="receipt-grand"><span>Grand total</span><strong>{money(sale.total_minor)}</strong></p></div>
      <footer>{payments.map((p, i) => <div key={i}><p><span>{payments.length > 1 ? `Paid by ${p.method === "cash" ? "cash" : "card"}` : "Payment method"}</span><strong>{payments.length > 1 ? money(p.amount_minor) : p.method === "cash" ? "Cash" : "Card"}</strong></p>{p.method === "cash" && <><p><span>Cash received</span><strong>{money(p.cash_received_minor)}</strong></p><p><span>Change returned</span><strong>{money(p.change_minor)}</strong></p></>}</div>)}{payments.length === 0 && <p><span>Payment method</span><strong>{isCredit ? "Credit / Khata" : sale.payment_method === "cash" ? "Cash" : "Card"}</strong></p>}<p className="receipt-thanks" style={{ whiteSpace: "pre-line" }}>{branding?.receipt_footer || "Thank you for shopping with us!"}</p><p className="receipt-provider">Powered by ZYRO</p></footer>
      <section className="fiscal-status">
        {(["FBR", "PRA"] as const).map(authority => {
          const submission = fiscal.data?.find(record => record.authority === authority);
          const enabled = authority === "FBR" ? sale.fbr_enabled_snapshot : sale.pra_enabled_snapshot;
          if (!enabled && !submission) return null;
          return <p key={authority}><strong>{authority}: </strong>{submission?.status === "submitted" && submission.external_invoice_reference
            ? <>Recorded reference: {submission.external_invoice_reference}. Environment and official verification are not established by this receipt.</>
            : <>Not fiscally confirmed{submission ? " (" + submission.status + ")" : " — submission not recorded"}.</>}</p>;
        })}
      </section>
    </article>
    <PrintButton nextSale={completed} share={{ saleId: id, phone: customerResult.data?.phone, message: shareMessage }} />
    {!completed && <Link className="no-print" href="/workspace/sales/scan">Scan invoice reference</Link>}
    {!completed && <section className="setup-card no-print"><h2>Returns and refunds</h2>
      {exchangedFromResult.data && <p className="muted">This sale is an exchange for an earlier refund.</p>}
      {refundsResult.data?.map(refund => <p key={refund.id}>{money(refund.amount_minor)} · {refund.method} · {refund.reason} · {new Date(refund.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT {exchanged.has(refund.id) ? <em>(exchanged)</em> : can("pos.sell") && <Link href={`/workspace/pos?exchange=${refund.id}`}>Start exchange sale →</Link>}</p>)}
      {isCredit && <p className="muted">This Khata sale has no cash or card payment to refund.</p>}
      {!isCredit && can("sales.refund") && sale.status === "completed" && (returnLines.some(line => line.remaining > 0)
        ? <RefundForm saleId={id} branchId={sale.branch_id} lines={returnLines} />
        : <p className="muted">All items on this invoice have been returned.</p>)}
    </section>}
  </main>;
}






