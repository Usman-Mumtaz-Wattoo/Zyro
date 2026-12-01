import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, CircleDollarSign, Download, Eye, FilePlus2, FileText, Mail, Printer, ReceiptText, Search, Send, Trash2 } from "lucide-react";
import { dateParam, filters, isUuid, PAGE_SIZE, pageParam, param, read, type Paged, type Params } from "../data";
import { count, date, minorToMajorInput, money, shortId, title } from "../format";
import { safepayStatus } from "../safepay";
import { ActionDialog, AutoSubmitSelect, InlineForm, RowMenu, SandboxCheckout, type MenuItem } from "../client";
import { Badge, Callout, Card, Cell, cx, EmptyState, ErrorState, href, Kpi, PageHeader, Pager, TestTag, styles as s } from "../ui";
import { Field, Reason, type PlanOption } from "./dialogs";

type Row = { id: string; number: string | null; organization_id: string; business_name: string; status: string; kind: string; test_mode: boolean; currency: string; subtotal_minor: number;
  discount_minor: number; tax_minor: number; total_minor: number; amount_paid_minor: number; amount_credited_minor: number; period_start: string | null; period_end: string | null;
  issue_date: string | null; due_date: string | null; created_at: string };
type Summary = { total: number; paid: number; unpaid: number; overdue: number; draft: number; void: number; invoiced: Record<string, number>; outstanding: Record<string, number> };
const BASE = "/platform-admin/invoices";
const balance = (i: { total_minor: number; amount_paid_minor: number; amount_credited_minor: number }) => Number(i.total_minor) - Number(i.amount_paid_minor) - Number(i.amount_credited_minor);
const perCurrency = (m: Record<string, number> | undefined) => m && Object.keys(m).length ? Object.entries(m).map(([c, v]) => money(v, c, { compact: true })).join(" · ") : money(0);

function invoiceDialogs(i: Row & { business_email?: string | null }): Record<string, Omit<import("../client").DialogProps, "trigger">> {
  const due = balance(i);
  return {
    issue: { intent: "invoice.action", title: "Issue invoice?", hidden: { id: i.id, action: "ISSUE" }, submitLabel: "Issue invoice", icon: <Send size={16}/>,
      description: "Assigns the next sequential number, freezes the amounts and seller/customer details, and sets the due date. Issued invoices cannot be edited — use a credit note." },
    discard: { intent: "invoice.action", title: "Discard draft?", hidden: { id: i.id, action: "DELETE_DRAFT" }, submitLabel: "Discard draft", danger: true, description: "Drafts have no number and no accounting effect." },
    void: { intent: "invoice.action", title: `Void ${i.number}?`, hidden: { id: i.id, action: "VOID" }, submitLabel: "Void invoice", danger: true, confirmText: i.number ?? undefined,
      description: "The invoice stays on record with status Void and its number is never reused. Invoices with payments cannot be voided.", children: <Reason/> },
    credit: { intent: "invoice.credit", title: "Issue credit note", hidden: { id: i.id }, submitLabel: "Issue credit note", icon: <ReceiptText size={16}/>,
      description: `Reduces the outstanding balance (${money(due, i.currency)}) with a numbered credit note. The original invoice is not edited.`,
      children: <><Field label="Credit amount" required><input className={s.input} name="amount" inputMode="decimal" required defaultValue={minorToMajorInput(due)}/></Field><Reason/></> },
    offline: { intent: "invoice.offline_payment", title: "Record verified offline payment", hidden: { id: i.id }, submitLabel: "Record payment", icon: <CircleDollarSign size={16}/>,
      confirmText: i.number ?? undefined, confirmLabel: "Type the invoice number to confirm",
      description: "Only record funds you have confirmed in ZYRO's bank account or cash register. A fully paid activation/renewal invoice starts the subscription period.",
      children: <div className={s.formGrid}>
        <Field label="Amount" required><input className={s.input} name="amount" inputMode="decimal" required defaultValue={minorToMajorInput(due)}/></Field>
        <Field label="Method" required><select className={s.select} name="method" defaultValue="BANK_TRANSFER"><option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option><option value="CHEQUE">Cheque</option><option value="OTHER">Other</option></select></Field>
        <Field label="Bank / receipt reference" required><input className={s.input} name="reference" required minLength={3} maxLength={120}/></Field>
        <Field label="Date received" required><input className={s.input} type="date" name="received_at" required/></Field>
        <label className={cx(s.check, s.full)}><input type="checkbox" name="verified" required/>I verified these funds were received in full.</label></div> },
  };
}

function invoiceMenu(i: Row, email?: string | null): MenuItem[] {
  const d = invoiceDialogs(i);
  const items: MenuItem[] = [{ kind: "link", label: "View", href: `${BASE}/${i.id}`, icon: <Eye size={15}/> }];
  if (i.status === "DRAFT") return [...items, { kind: "dialog", label: "Issue", icon: <Send size={15}/>, dialog: d.issue }, { kind: "separator" }, { kind: "dialog", label: "Discard draft", icon: <Trash2 size={15}/>, danger: true, dialog: d.discard }];
  items.push({ kind: "link", label: "Print / Save as PDF", href: `${BASE}/${i.id}/print`, icon: <Printer size={15}/>, external: true });
  if (email) items.push({ kind: "link", label: "Send by email", href: `${BASE}/${i.id}?send=1`, icon: <Mail size={15}/> });
  if (["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(i.status)) {
    if (!i.test_mode) items.push({ kind: "dialog", label: "Record offline payment", icon: <CircleDollarSign size={15}/>, dialog: d.offline });
    items.push({ kind: "dialog", label: "Create credit note", icon: <ReceiptText size={15}/>, dialog: d.credit });
    if (Number(i.amount_paid_minor) === 0) items.push({ kind: "separator" }, { kind: "dialog", label: "Void", icon: <Ban size={15}/>, danger: true, dialog: d.void });
  }
  return items;
}

export async function InvoicesPage({ sp }: { sp: Params }) {
  const page = pageParam(sp);
  const test = param(sp, "test", ["exclude", "only", "include"]) ?? "exclude";
  const f = filters({ search: param(sp, "search"), status: param(sp, "status", ["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE", "VOID"]), test,
    organization_id: isUuid(param(sp, "organization")) ? param(sp, "organization") : undefined, from: dateParam(sp, "from"), to: dateParam(sp, "to") });
  const result = await read<Paged<Row> & { summary: Summary }>("platform_invoices", { p_filters: f, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE });
  const sum = result.data?.summary;
  return <>
    <PageHeader title="Invoices" description="Invoices issued by ZYRO to its business customers for subscriptions. These are separate from the POS sales invoices businesses issue to their own customers."
      actions={<><a className={cx(s.btn, s.secondary)} href={href("/platform-admin/export/invoices", sp, { page: null })}><Download size={15}/>Export CSV</a>
        <Link className={cx(s.btn, s.primary)} href={`${BASE}/new${f.organization_id ? `?organization=${f.organization_id}` : ""}`}><FilePlus2 size={15}/>New invoice</Link></>}/>
    <div className={s.kpis}>
      <Kpi label="Total invoices" value={sum ? count(sum.total) : "—"} hint={test === "exclude" ? "Excludes TEST invoices." : "Includes TEST invoices."}/>
      <Kpi label="Paid" value={sum ? count(sum.paid) : "—"} hint="Fully settled by payments and credits." href={`${BASE}?status=PAID`}/>
      <Kpi label="Unpaid" value={sum ? count(sum.unpaid) : "—"} hint="Issued or partially paid, not yet due." href={`${BASE}?status=ISSUED`}/>
      <Kpi label="Overdue" value={sum ? count(sum.overdue) : "—"} hint="Past the due date with a balance." href={`${BASE}?status=OVERDUE`}/>
      <Kpi label="Draft" value={sum ? count(sum.draft) : "—"} hint="Not yet issued; no number assigned." href={`${BASE}?status=DRAFT`}/>
      <Kpi label="Voided" value={sum ? count(sum.void) : "—"} hint="Cancelled invoices kept for the record." href={`${BASE}?status=VOID`}/>
      <Kpi label="Total invoiced" value={perCurrency(sum?.invoiced)} hint="Issued, non-test invoices. Currencies are shown separately."/>
      <Kpi label="Outstanding balance" value={perCurrency(sum?.outstanding)} hint="Unpaid balance on open, non-test invoices."/>
    </div>
    <Card flush>
      <form className={s.toolbar} action={BASE} method="get">
        <div className={s.searchBox}><Search size={15}/><input className={s.input} type="search" name="search" defaultValue={f.search} placeholder="Invoice number or business" maxLength={100} aria-label="Search invoices"/></div>
        <AutoSubmitSelect name="status" defaultValue={f.status ?? ""} aria-label="Status"><option value="">All statuses</option>{["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE", "VOID"].map(x => <option key={x} value={x}>{title(x)}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="test" defaultValue={test} aria-label="Test data"><option value="exclude">Real invoices</option><option value="only">TEST invoices only</option><option value="include">Real and TEST</option></AutoSubmitSelect>
        <input className={s.input} type="date" name="from" defaultValue={f.from} aria-label="Issued from"/><input className={s.input} type="date" name="to" defaultValue={f.to} aria-label="Issued to"/>
        {f.organization_id && <input type="hidden" name="organization" value={f.organization_id}/>}
        <button className={cx(s.btn, s.secondary)}>Apply</button>{Object.keys(f).length > 1 && <Link className={cx(s.btn, s.ghost)} href={BASE}>Clear</Link>}
      </form>
      {result.error ? <ErrorState message={result.error} retryHref={BASE}/> : !result.data?.rows.length
        ? <EmptyState icon={<FileText size={18}/>} title="No invoices" body="Renewal invoices are issued by the billing cycle; activation and manual invoices are created here." action={<Link className={cx(s.btn, s.primary, s.sm)} href={`${BASE}/new`}>New invoice</Link>}/>
        : <><div className={s.tableWrap}><table className={s.table}>
          <thead><tr><th>Invoice</th><th>Business</th><th>Billing period</th><th>Issued</th><th>Due</th><th className={s.right}>Subtotal</th><th className={s.right}>Tax</th><th className={s.right}>Total</th><th>Currency</th><th>Status</th><th aria-label="Actions"/></tr></thead>
          <tbody>{result.data.rows.map(i => <tr key={i.id}>
            <td><span className={s.row}><Cell title={i.number ?? "Draft"} sub={title(i.kind)} href={`${BASE}/${i.id}`}/>{i.test_mode && <TestTag/>}</span></td>
            <td><Cell title={i.business_name} href={`/platform-admin/businesses/${i.organization_id}`}/></td>
            <td>{i.period_start ? `${date(i.period_start)} – ${date(i.period_end)}` : "—"}</td><td>{date(i.issue_date)}</td><td>{date(i.due_date)}</td>
            <td className={cx(s.right, s.tabular)}>{money(i.subtotal_minor, i.currency)}</td><td className={cx(s.right, s.tabular)}>{money(i.tax_minor, i.currency)}</td>
            <td className={cx(s.right, s.tabular)}><strong>{money(i.total_minor, i.currency)}</strong></td><td>{i.currency}</td><td><Badge status={i.status}/></td>
            <td className={s.right}><RowMenu items={invoiceMenu(i, "yes")}/></td></tr>)}</tbody></table></div>
          <Pager total={result.data.total} page={page} pageSize={PAGE_SIZE} sp={sp} base={BASE}/></>}
    </Card>
  </>;
}

type Detail = Row & { business_name: string; plan_name: string | null; coupon_code: string | null; notes: string | null; tax_rate_bps: number; tax_inclusive: boolean; tax_label: string | null; paid_at: string | null;
  voided_at: string | null; void_reason: string | null;
  seller: Record<string, string | null> | null; customer: Record<string, string | null> | null; seller_preview: Record<string, string | null> | null; customer_preview: Record<string, string | null> | null;
  lines: { id: string; position: number; kind: string; description: string; quantity: number; unit_minor: number; amount_minor: number; period_start: string | null; period_end: string | null }[];
  payments: { id: string; gateway: string; environment: string; method: string; status: string; amount_minor: number; currency: string; gateway_reference: string | null; external_reference: string | null; created_at: string; succeeded_at: string | null }[];
  credit_notes: { id: string; number: string; amount_minor: number; reason: string; created_at: string }[] };

export function InvoiceDocument({ inv }: { inv: Detail }) {
  const seller = inv.seller ?? inv.seller_preview ?? {}; const customer = inv.customer ?? inv.customer_preview ?? {};
  const lastPayment = inv.payments.find(p => ["SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED"].includes(p.status));
  return <article className={s.invoiceDoc}>
    <div className={s.between} style={{ alignItems: "flex-start", marginBottom: 28 }}>
      <div><Image src="/brand/zyro-light.svg" alt="ZYRO" width={121} height={36}/>{seller.name && seller.name !== "ZYRO" && <div style={{ marginTop: 8, fontWeight: 650 }}>{seller.name}</div>}
        <div style={{ marginTop: 10, color: "#737987", fontSize: 12.5, lineHeight: 1.6, whiteSpace: "pre-line" }}>{[seller.address, seller.email, seller.website, seller.tax_registration ? `Tax reg. ${seller.tax_registration}` : null].filter(Boolean).join("\n")}</div></div>
      <div style={{ textAlign: "right" }}><div style={{ fontSize: 22, fontWeight: 650, letterSpacing: "-0.02em" }}>{inv.test_mode ? "TEST INVOICE" : inv.status === "DRAFT" ? "DRAFT INVOICE" : "INVOICE"}</div>
        <div className={s.mono} style={{ marginTop: 4 }}>{inv.number ?? "Not yet issued"}</div>
        <div style={{ marginTop: 10, fontSize: 12.5, color: "#737987", lineHeight: 1.7 }}>Issued {date(inv.issue_date)}<br/>Due {date(inv.due_date)}{inv.status === "VOID" && <><br/><strong style={{ color: "#c4323d" }}>VOID</strong></>}</div></div>
    </div>
    <div style={{ marginBottom: 24 }}><div style={{ fontSize: 11, color: "#737987", fontWeight: 600, letterSpacing: "0.05em" }}>BILL TO</div>
      <div style={{ marginTop: 6, lineHeight: 1.6 }}><strong>{customer.name}</strong><br/>{[customer.contact, customer.email, customer.address, customer.country, customer.tax_id ? `Tax ID ${customer.tax_id}` : null].filter(Boolean).map(l => <span key={l}>{l}<br/></span>)}</div></div>
    <table><thead><tr><th>Description</th><th>Billing period</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Unit price</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
      <tbody>{inv.lines.map(l => <tr key={l.id}><td>{l.description}</td><td>{l.period_start ? `${date(l.period_start)} – ${date(l.period_end)}` : "—"}</td>
        <td style={{ textAlign: "right" }} className={s.tabular}>{l.quantity}</td><td style={{ textAlign: "right" }} className={s.tabular}>{money(l.unit_minor, inv.currency)}</td><td style={{ textAlign: "right" }} className={s.tabular}>{money(l.amount_minor, inv.currency)}</td></tr>)}</tbody></table>
    <div className={s.invoiceTotals}>
      <div><span>Subtotal</span><span className={s.tabular}>{money(inv.subtotal_minor, inv.currency)}</span></div>
      {Number(inv.discount_minor) > 0 && <div><span>Discount{inv.coupon_code ? ` (${inv.coupon_code})` : ""}</span><span className={s.tabular}>−{money(inv.discount_minor, inv.currency)}</span></div>}
      {Number(inv.tax_rate_bps) > 0 && <div><span>{inv.tax_label ?? "Tax"} {(inv.tax_rate_bps / 100).toFixed(2)}%{inv.tax_inclusive ? " (included)" : ""}</span><span className={s.tabular}>{money(inv.tax_minor, inv.currency)}</span></div>}
      <div className={s.grand}><span>Total</span><span className={s.tabular}>{money(inv.total_minor, inv.currency)}</span></div>
      {Number(inv.amount_paid_minor) > 0 && <div><span>Paid</span><span className={s.tabular}>−{money(inv.amount_paid_minor, inv.currency)}</span></div>}
      {Number(inv.amount_credited_minor) > 0 && <div><span>Credited</span><span className={s.tabular}>−{money(inv.amount_credited_minor, inv.currency)}</span></div>}
      <div style={{ fontWeight: 650 }}><span>Balance due</span><span className={s.tabular}>{money(balance(inv), inv.currency)}</span></div>
    </div>
    <div style={{ marginTop: 28, paddingTop: 14, borderTop: "1px solid #e8eaf0", fontSize: 12, color: "#737987", lineHeight: 1.6 }}>
      Payment status: <strong style={{ color: "#171a21" }}>{title(inv.status)}</strong>{lastPayment ? ` · ${lastPayment.gateway === "SAFEPAY" ? "Safepay (sandbox)" : "Offline"} · ${lastPayment.gateway_reference ?? lastPayment.external_reference ?? ""} · ${date(lastPayment.succeeded_at)}` : ""}
      {inv.notes && <><br/>{inv.notes}</>}{inv.test_mode && <><br/><strong>TEST DATA — not a demand for payment.</strong></>}
    </div>
  </article>;
}

export async function InvoiceDetailPage({ id, sp }: { id: string; sp: Params }) {
  if (!isUuid(id)) notFound();
  const res = await read<Detail>("platform_invoice_detail", { p_invoice: id });
  if (res.error) return <><PageHeader title="Invoice"/><Card><ErrorState message={res.error}/></Card></>;
  const inv = res.data; if (!inv) notFound();
  const d = invoiceDialogs(inv); const open = ["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(inv.status);
  const customer = inv.customer ?? inv.customer_preview ?? {};
  const gw = safepayStatus();
  const mail = customer.email ? `mailto:${customer.email}?subject=${encodeURIComponent(`ZYRO invoice ${inv.number}`)}&body=${encodeURIComponent(`Hello ${customer.name ?? ""},\n\nYour ZYRO invoice ${inv.number} for ${money(inv.total_minor, inv.currency)} is due on ${date(inv.due_date)}.\nBalance due: ${money(balance(inv), inv.currency)}.\n\nThank you,\nZYRO`)}` : null;
  return <>
    <PageHeader title={inv.number ?? "Draft invoice"} description={<>{inv.business_name} · {title(inv.kind)}{inv.plan_name ? ` · ${inv.plan_name}` : ""}</>}
      actions={<>
        {inv.status === "DRAFT" && <><ActionDialog {...d.discard} trigger={{ label: "Discard", variant: "dangerOutline", icon: <Trash2 size={15}/> }}/><ActionDialog {...d.issue} trigger={{ label: "Issue invoice", variant: "primary", icon: <Send size={15}/> }}/></>}
        {inv.status !== "DRAFT" && <a className={cx(s.btn, s.secondary)} href={`${BASE}/${inv.id}/print`} target="_blank" rel="noopener"><Printer size={15}/>Print / PDF</a>}
        {inv.status !== "DRAFT" && mail && <ActionDialog intent="invoice.action" hidden={{ id: inv.id, action: "MARK_SENT", reason: `Emailed to ${customer.email}` }} defaultOpen={sp.send === "1"}
          title="Send invoice by email" submitLabel="Record as sent" description={<>ZYRO does not have a transactional email provider connected. Open the prepared message in your mail app, attach the PDF from Print / PDF, then record it as sent.</>}
          trigger={{ label: "Email", icon: <Mail size={15}/> }}><a className={cx(s.btn, s.secondary)} href={mail}><Mail size={15}/>Open prepared email to {customer.email}</a></ActionDialog>}
        {open && inv.test_mode && <SandboxCheckout invoiceId={inv.id} disabled={!(gw.apiKey && gw.secretKey)}/>}
        {open && !inv.test_mode && <ActionDialog {...d.offline} trigger={{ label: "Record payment", variant: "primary", icon: <CircleDollarSign size={15}/> }}/>}
        {open && <RowMenu label="More actions" items={[{ kind: "dialog", label: "Create credit note", icon: <ReceiptText size={15}/>, dialog: d.credit },
          ...(Number(inv.amount_paid_minor) === 0 ? [{ kind: "separator" as const }, { kind: "dialog" as const, label: "Void invoice", icon: <Ban size={15}/>, danger: true, dialog: d.void }] : [])]}/>}
      </>}>
      <div className={s.row} style={{ marginTop: 10 }}><Badge status={inv.status}/>{inv.test_mode && <TestTag/>}<span className={s.muted} style={{ fontSize: 12.5 }}>Balance {money(balance(inv), inv.currency)}</span></div>
    </PageHeader>
    {inv.status === "DRAFT" && <Callout>Drafts can be discarded. Issuing assigns a permanent sequential number and locks the amounts; later adjustments use credit notes.</Callout>}
    {inv.status === "VOID" && <Callout tone="warn">Voided {date(inv.voided_at, true)} — {inv.void_reason}</Callout>}
    {inv.test_mode && open && !(gw.apiKey && gw.secretKey) && <Callout tone="warn">Add Safepay sandbox credentials to the server environment to run a test payment. See Payments → Gateway.</Callout>}
    <div className={s.split}>
      <InvoiceDocument inv={inv}/>
      <div className={s.stack}>
        <Card title="Payment history" flush>{!inv.payments.length ? <p className={s.muted} style={{ padding: 18, margin: 0 }}>No payments yet.</p>
          : <ul className={s.list}>{inv.payments.map(p => <li key={p.id}><Link href={`/platform-admin/payments/${p.id}`} className={s.listItem}><span className={s.cellMain}><strong className={s.tabular}>{money(p.amount_minor, p.currency)}</strong>
            <span>{p.gateway === "SAFEPAY" ? "Safepay sandbox" : `Offline · ${title(p.method)}`} · {date(p.created_at, true)}</span></span><Badge status={p.status}/></Link></li>)}</ul>}</Card>
        {inv.credit_notes.length > 0 && <Card title="Credit notes" flush><ul className={s.list}>{inv.credit_notes.map(c => <li key={c.id} className={s.listItem}>
          <span className={s.cellMain}><strong className={s.mono}>{c.number}</strong><span>{c.reason}</span></span><span className={s.tabular}>−{money(c.amount_minor, inv.currency)}</span></li>)}</ul></Card>}
        <Card title="Business"><p style={{ margin: 0 }}><Link href={`/platform-admin/businesses/${inv.organization_id}`} style={{ fontWeight: 550 }}>{inv.business_name}</Link></p>
          <p className={s.muted} style={{ margin: "4px 0 0", fontSize: 12.5 }}>Subscription: <Link href={`/platform-admin/subscriptions/${inv.organization_id}`}>view</Link> · ID <span className={s.mono}>{shortId(inv.organization_id)}</span></p></Card>
      </div>
    </div>
  </>;
}

export async function NewInvoicePage({ sp }: { sp: Params }) {
  const org = isUuid(param(sp, "organization")) ? param(sp, "organization")! : "";
  const plans = await read<PlanOption[]>("platform_plan_catalog");
  const paid = (plans.data ?? []).filter(p => p.plan_type === "PAID" && !p.archived_at);
  return <>
    <PageHeader title="New invoice" description="Creates a draft. Review it, then issue it to assign a number."/>
    <Card>
      <InlineForm intent="invoice.create" submitLabel="Create draft" redirectTemplate="/platform-admin/invoices/{invoice}" alwaysEnabled>
        <div className={s.formGrid}>
          <Field label="Business ID" required help={<>Find it on the <Link href="/platform-admin/businesses" style={{ textDecoration: "underline" }}>Businesses</Link> page.</>}><input className={s.input} name="organization" required defaultValue={org} pattern="[0-9a-fA-F-]{36}"/></Field>
          <Field label="Invoice type" required><select className={s.select} name="kind" defaultValue="ACTIVATION"><option value="ACTIVATION">Activation — starts a paid plan when paid</option><option value="RENEWAL">Renewal — next period of the current plan</option><option value="MANUAL">Manual — custom line items</option></select></Field>
          <Field label="Plan" help="Activation/renewal only. Blank uses the pending or current plan."><select className={s.select} name="plan" defaultValue=""><option value="">Current or pending plan</option>{paid.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Billing interval" help="Activation/renewal only."><select className={s.select} name="interval" defaultValue=""><option value="">Current interval</option><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></select></Field>
          <label className={cx(s.check, s.full)}><input type="checkbox" name="test_mode"/><span><span style={{ fontWeight: 500 }}>TEST invoice (sandbox)</span><br/><span className={s.help}>Numbered separately, payable only through the Safepay sandbox, never changes subscriptions and is excluded from revenue.</span></span></label>
        </div>
        <fieldset className={s.fieldset}><legend>Manual line items</legend>
          <p className={s.help} style={{ margin: 0 }}>Used only for Manual invoices. Amounts in major units; negative amounts are not allowed (use a credit note).</p>
          {[0, 1, 2, 3, 4].map(i => <div key={i} className={s.row} style={{ flexWrap: "nowrap" }}>
            <input className={s.input} name={`line_${i}_description`} placeholder={`Line ${i + 1} description`} maxLength={300} aria-label={`Line ${i + 1} description`}/>
            <input className={s.input} style={{ width: 90 }} name={`line_${i}_quantity`} type="number" min={1} defaultValue={1} aria-label={`Line ${i + 1} quantity`}/>
            <input className={s.input} style={{ width: 140 }} name={`line_${i}_unit`} inputMode="decimal" placeholder="Unit price" aria-label={`Line ${i + 1} unit price`}/></div>)}
          <div className={s.formGrid}><Field label="Currency"><input className={s.input} name="currency" defaultValue="PKR" maxLength={3}/></Field><Field label="Notes"><input className={s.input} name="notes" maxLength={1000}/></Field></div>
        </fieldset>
      </InlineForm>
    </Card>
  </>;
}

export async function InvoicePrintPage({ id }: { id: string }) {
  if (!isUuid(id)) notFound();
  const res = await read<Detail>("platform_invoice_detail", { p_invoice: id });
  if (!res.data) notFound();
  return <InvoiceDocument inv={res.data}/>;
}
