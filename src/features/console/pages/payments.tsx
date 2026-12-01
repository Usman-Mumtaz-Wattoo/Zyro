import Link from "next/link";
import { notFound } from "next/navigation";
import { CreditCard, Download, Eye, FileText, FlaskConical, Layers, PlugZap, RefreshCcw, RotateCcw, Search, Undo2 } from "lucide-react";
import { dateParam, filters, isUuid, PAGE_SIZE, pageParam, param, read, type Paged, type Params } from "../data";
import { count, date, labelFor, minorToMajorInput, money, percent, shortId, title } from "../format";
import { safepayStatus } from "../safepay";
import { ActionButton, ActionDialog, AutoSubmitSelect, CopyButton, RowMenu, type MenuItem } from "../client";
import { Badge, Callout, Card, Cell, cx, DL, EmptyState, ErrorState, href, Kpi, PageHeader, Pager, Tabs, TestTag, styles as s } from "../ui";
import { Field, Reason } from "./dialogs";
import { PlatformPayments } from "@/features/platform/payments";

type Row = { id: string; invoice_id: string; invoice_number: string | null; organization_id: string; business_name: string; customer_email: string | null; plan_name: string | null;
  gateway: string; environment: string; method: string; status: string; amount_minor: number; refunded_minor: number; currency: string; gateway_reference: string | null;
  external_reference: string | null; failure_reason: string | null; created_at: string; succeeded_at: string | null; test_mode: boolean };
type Summary = { succeeded: number; failed: number; pending: number; refunded: number; cancelled: number; sandbox_amount: Record<string, number>; verified_amount: Record<string, number>; average: Record<string, number> };
type Gateway = { ingest_key_configured: boolean; safepay_enabled: boolean; last_event_at: string | null; last_success_at: string | null; events_7d: Record<string, number>;
  recent_events: { id: number; environment: string; source: string; event_type: string | null; tracker: string | null; signature_valid: boolean | null; verified_state: string | null; outcome: string; received_at: string }[] };
const BASE = "/platform-admin/payments";

function paymentMenu(p: { id: string; invoice_id: string; organization_id: string; gateway: string; environment: string; status: string; gateway_reference: string | null; amount_minor: number; refunded_minor: number; currency: string }): MenuItem[] {
  const items: MenuItem[] = [
    { kind: "link", label: "View details", href: `${BASE}/${p.id}`, icon: <Eye size={15}/> },
    { kind: "link", label: "View invoice", href: `/platform-admin/invoices/${p.invoice_id}`, icon: <FileText size={15}/> },
    { kind: "link", label: "View subscription", href: `/platform-admin/subscriptions/${p.organization_id}`, icon: <Layers size={15}/> },
  ];
  if (p.gateway === "SAFEPAY" && p.gateway_reference && ["PENDING", "PROCESSING", "FAILED"].includes(p.status))
    items.push({ kind: "dialog", label: "Check status with Safepay", icon: <RefreshCcw size={15}/>, dialog: { intent: "payment.check", title: "Check payment status", hidden: { tracker: p.gateway_reference },
      description: "Fetches the authoritative tracker state from the Safepay sandbox reporter API and records the result.", submitLabel: "Check now" } });
  if (p.status === "FAILED" && p.environment === "SANDBOX")
    items.push({ kind: "link", label: "Retry payment (new checkout)", href: `/platform-admin/invoices/${p.invoice_id}`, icon: <RotateCcw size={15}/> });
  if (p.gateway === "OFFLINE" && ["SUCCEEDED", "PARTIALLY_REFUNDED"].includes(p.status))
    items.push({ kind: "separator" }, { kind: "dialog", label: "Record refund", icon: <Undo2 size={15}/>, danger: true, dialog: { intent: "payment.refund", title: "Record refund", danger: true, hidden: { id: p.id },
      description: "Record a refund you have already returned to the customer (bank transfer or cash). ZYRO does not move money.", submitLabel: "Record refund",
      children: <><Field label="Amount" required help={`Refundable: ${money(Number(p.amount_minor) - Number(p.refunded_minor), p.currency)}`}><input className={s.input} name="amount" inputMode="decimal" required defaultValue={minorToMajorInput(Number(p.amount_minor) - Number(p.refunded_minor))}/></Field>
        <Field label="Refund reference"><input className={s.input} name="reference" maxLength={120}/></Field><Reason/></> } });
  return items;
}

export async function PaymentsPage({ sp }: { sp: Params }) {
  const tab = param(sp, "tab", ["transactions", "gateway", "reports"]) ?? "transactions";
  const gw = safepayStatus();
  return <>
    <PageHeader title="Payments" description="ZYRO subscription payments. The Safepay SANDBOX is the only enabled gateway; live collection is disabled in this release."
      actions={<>{tab === "transactions" && <a className={cx(s.btn, s.secondary)} href={href("/platform-admin/export/payments", sp, { page: null, tab: null })}><Download size={15}/>Export CSV</a>}</>}>
      <div className={s.row} style={{ marginTop: 10 }}><span className={s.envPill}><FlaskConical size={11}/>SAFEPAY SANDBOX</span>{gw.apiKey && gw.secretKey ? <Badge tone="green" label="Credentials configured"/> : <Badge tone="amber" label="Credentials missing"/>}</div>
    </PageHeader>
    <Tabs items={[["transactions", "Transactions"], ["gateway", "Gateway"], ["reports", "Unverified reports"]].map(([k, l]) => ({ href: `${BASE}?tab=${k}`, label: l, active: tab === k }))}/>
    {tab === "transactions" && <Transactions sp={sp}/>}
    {tab === "gateway" && <GatewayTab/>}
    {tab === "reports" && <Card><PlatformPayments search={param(sp, "search")} page={param(sp, "page")}/></Card>}
  </>;
}

async function Transactions({ sp }: { sp: Params }) {
  const page = pageParam(sp);
  const f = filters({ search: param(sp, "search"), status: param(sp, "status", ["PENDING", "PROCESSING", "SUCCEEDED", "FAILED", "CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED"]),
    environment: param(sp, "environment", ["SANDBOX", "OFFLINE"]), gateway: param(sp, "gateway", ["SAFEPAY", "OFFLINE"]), from: dateParam(sp, "from"), to: dateParam(sp, "to") });
  const result = await read<Paged<Row> & { summary: Summary }>("platform_payments", { p_filters: f, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE });
  const sum = result.data?.summary;
  const attempts = sum ? sum.succeeded + sum.failed : 0;
  const anyFilter = Object.keys(f).length > 0;
  return <>
    <div className={s.kpis}>
      <Kpi label="Successful" value={sum ? count(sum.succeeded) : "—"} hint="Settled payments, including later refunds." href={`${BASE}?status=SUCCEEDED`}/>
      <Kpi label="Failed" value={sum ? count(sum.failed) : "—"} hint="Payments the gateway reported as not completed." href={`${BASE}?status=FAILED`}/>
      <Kpi label="Pending" value={sum ? count(sum.pending) : "—"} hint="Awaiting a verified gateway result." href={`${BASE}?status=PENDING`}/>
      <Kpi label="Refunded" value={sum ? count(sum.refunded) : "—"} hint="Fully or partially refunded payments." href={`${BASE}?status=REFUNDED`}/>
      <Kpi label="Success rate" value={attempts ? percent((sum!.succeeded / attempts) * 100) : "—"} hint="Succeeded ÷ (succeeded + failed)."/>
      <Kpi label="Sandbox total · TEST DATA" value={sum ? Object.entries(sum.sandbox_amount).map(([c, v]) => money(v, c, { compact: true })).join(" · ") || money(0) : "—"} hint="Safepay sandbox payments. Never counted as revenue."/>
      <Kpi label="Verified collected (net)" value={sum ? Object.entries(sum.verified_amount).map(([c, v]) => money(v, c, { compact: true })).join(" · ") || money(0) : "—"} hint="Offline payments verified by the owner, net of refunds."/>
      <Kpi label="Average transaction" value={sum ? Object.entries(sum.average).map(([c, v]) => money(v, c, { compact: true })).join(" · ") || "—" : "—"} hint="Average settled payment amount, per currency."/>
    </div>
    <Card flush>
      <form className={s.toolbar} action={BASE} method="get">
        <div className={s.searchBox}><Search size={15}/><input className={s.input} type="search" name="search" defaultValue={f.search} placeholder="Reference, invoice number or business" maxLength={100} aria-label="Search payments"/></div>
        <AutoSubmitSelect name="status" defaultValue={f.status ?? ""} aria-label="Status"><option value="">All statuses</option>{["SUCCEEDED", "PENDING", "PROCESSING", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED", "CANCELLED"].map(x => <option key={x} value={x}>{labelFor(x)}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="environment" defaultValue={f.environment ?? ""} aria-label="Environment"><option value="">All environments</option><option value="SANDBOX">Sandbox (test)</option><option value="OFFLINE">Offline (verified)</option></AutoSubmitSelect>
        <input className={s.input} type="date" name="from" defaultValue={f.from} aria-label="From"/><input className={s.input} type="date" name="to" defaultValue={f.to} aria-label="To"/>
        <button className={cx(s.btn, s.secondary)}>Apply</button>{anyFilter && <Link className={cx(s.btn, s.ghost)} href={BASE}>Clear</Link>}
      </form>
      {result.error ? <ErrorState message={result.error} retryHref={BASE}/> : !result.data?.rows.length
        ? <EmptyState icon={<CreditCard size={18}/>} title={anyFilter ? "No payments match" : "No payments yet"} body="Payments appear when an invoice is paid through the Safepay sandbox or a verified offline payment is recorded."/>
        : <><div className={s.tableWrap}><table className={s.table}>
          <thead><tr><th>Transaction</th><th>Business</th><th>Customer</th><th>Plan</th><th>Invoice</th><th className={s.right}>Amount</th><th>Gateway</th><th>Method</th><th>Date</th><th>Status</th><th aria-label="Actions"/></tr></thead>
          <tbody>{result.data.rows.map(p => <tr key={p.id}>
            <td><span className={s.row}><Cell title={<span className={s.mono}>{shortId(p.id)}</span>} sub={p.gateway_reference ?? p.external_reference ?? undefined} href={`${BASE}/${p.id}`}/>{p.environment === "SANDBOX" && <TestTag/>}</span></td>
            <td><Cell title={p.business_name} href={`/platform-admin/businesses/${p.organization_id}`}/></td><td>{p.customer_email ?? "—"}</td><td>{p.plan_name ?? "—"}</td>
            <td><Link href={`/platform-admin/invoices/${p.invoice_id}`}>{p.invoice_number ?? "Draft"}</Link></td>
            <td className={cx(s.right, s.tabular)}>{money(p.amount_minor, p.currency)}{Number(p.refunded_minor) > 0 && <div className={s.muted} style={{ fontSize: 11.5 }}>−{money(p.refunded_minor, p.currency)} refunded</div>}</td>
            <td>{p.gateway === "SAFEPAY" ? "Safepay" : "Offline"}</td><td>{title(p.method)}</td><td>{date(p.created_at, true)}</td>
            <td><Badge status={p.status}/>{p.failure_reason && <div className={s.muted} style={{ fontSize: 11.5, maxWidth: 200, whiteSpace: "normal" }}>{p.failure_reason}</div>}</td>
            <td className={s.right}><RowMenu items={paymentMenu(p)}/></td></tr>)}</tbody></table></div>
          <Pager total={result.data.total} page={page} pageSize={PAGE_SIZE} sp={sp} base={BASE}/></>}
    </Card>
  </>;
}

async function GatewayTab() {
  const [status, cfg] = [safepayStatus(), await read<Gateway>("platform_gateway_status")];
  const g = cfg.data;
  const webhook = status.siteUrl ? `${status.siteUrl}/api/billing/safepay/webhook` : null;
  const problems = g ? (g.events_7d.signature_invalid ?? 0) + (g.events_7d.amount_mismatch ?? 0) + (g.events_7d.needs_review ?? 0) : 0;
  const check = (ok: boolean, label: string, hint: string) => <li className={s.listItem}><span className={s.cellMain}><strong style={{ fontWeight: 500 }}>{label}</strong><span>{hint}</span></span>{ok ? <Badge tone="green" label="Ready"/> : <Badge tone="amber" label="Action needed"/>}</li>;
  return <>
    {cfg.error && <Callout tone="warn">{cfg.error}</Callout>}
    <div className={s.split}>
      <Card title="Safepay" description="Sandbox environment · PKR" actions={<ActionButton intent="settings.test_safepay" size="sm" icon={<PlugZap size={14}/>}>Test connection</ActionButton>} flush>
        <ul className={s.list}>
          {check(!status.liveRequested, "Environment", status.liveRequested ? "SAFEPAY_ENVIRONMENT is not 'sandbox' — the gateway is disabled for safety." : "Sandbox only. Live mode is not available in this release.")}
          {check(status.apiKey, "Sandbox API key", "SAFEPAY_SANDBOX_API_KEY (server environment)")}
          {check(status.secretKey, "Sandbox secret key", "SAFEPAY_SANDBOX_SECRET_KEY (server environment, never sent to the browser)")}
          {check(status.webhookSecret, "Webhook shared secret", "SAFEPAY_SANDBOX_WEBHOOK_SECRET — verifies X-SFPY-SIGNATURE")}
          {check(status.ingestSecret && Boolean(g?.ingest_key_configured), "Server ingest key", g?.ingest_key_configured ? "Registered — results can be recorded." : "Set ZYRO_BILLING_INGEST_SECRET, then register it in Settings → Payments.")}
          {check(Boolean(g?.safepay_enabled), "Gateway enabled", "Settings → Payments")}
          {check(Boolean(status.siteUrl), "Return & webhook URL", webhook ?? "Set SITE_URL")}
        </ul>
      </Card>
      <div className={s.stack}>
        <Card title="Webhook health"><DL items={[["Last event received", date(g?.last_event_at, true)], ["Last successful payment", date(g?.last_success_at, true)],
          ["Events (7 days)", count(Object.values(g?.events_7d ?? {}).reduce((a, b) => a + b, 0))], ["Problems (7 days)", problems ? <Badge key="p" tone="red" label={`${problems} need review`}/> : "None"]]}/>
          {webhook && <div className={s.row} style={{ marginTop: 14 }}><span className={s.mono} style={{ overflowWrap: "anywhere" }}>{webhook}</span><CopyButton value={webhook} label="Copy webhook URL"/></div>}
          <p className={s.help} style={{ marginBottom: 0 }}>Add this endpoint in the Safepay sandbox dashboard (Developers → Endpoints). Redirects are never trusted: every result is confirmed through Safepay’s reporter API.</p></Card>
        <Card title="Other providers" flush><ul className={s.list}>{["JazzCash", "Easypaisa", "Bank transfer gateway"].map(n => <li key={n} className={s.listItem}><span>{n}</span><Badge tone="gray" label="Not connected"/></li>)}</ul></Card>
      </div>
    </div>
    <Card title="Recent gateway events" flush>{!g?.recent_events.length ? <EmptyState icon={<PlugZap size={18}/>} title="No gateway events yet" body="Webhook deliveries, return redirects and manual status checks are logged here (idempotently)."/>
      : <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Received</th><th>Source</th><th>Event</th><th>Tracker</th><th>Signature</th><th>Verified state</th><th>Outcome</th></tr></thead>
        <tbody>{g.recent_events.map(e => <tr key={e.id}><td>{date(e.received_at, true)}</td><td>{title(e.source)}</td><td>{e.event_type ?? "—"}</td><td className={s.mono}>{e.tracker ?? "—"}</td>
          <td>{e.signature_valid === null ? "—" : e.signature_valid ? <Badge tone="green" label="Valid"/> : <Badge tone="red" label="Invalid"/>}</td><td>{e.verified_state ?? "—"}</td>
          <td><Badge tone={e.outcome === "succeeded" ? "green" : ["failed", "signature_invalid", "amount_mismatch"].includes(e.outcome) ? "red" : e.outcome === "needs_review" ? "amber" : "gray"} label={title(e.outcome)} plain/></td></tr>)}</tbody></table></div>}</Card>
  </>;
}

type PaymentDetail = Row & { invoice_status: string; invoice_total_minor: number; tax_minor: number; discount_minor: number; gateway_state: string | null; received_at: string | null; updated_at: string;
  refunds: { id: string; amount_minor: number; reason: string; external_reference: string | null; created_at: string }[];
  gateway_events: { source: string; event_type: string | null; verified_state: string | null; signature_valid: boolean | null; outcome: string; received_at: string }[] };

export async function PaymentDetailPage({ id }: { id: string }) {
  if (!isUuid(id)) notFound();
  const res = await read<PaymentDetail>("platform_payment_detail", { p_payment: id });
  if (res.error) return <><PageHeader title="Payment"/><Card><ErrorState message={res.error}/></Card></>;
  const p = res.data; if (!p) notFound();
  const menu = paymentMenu(p).filter(i => !(i.kind === "link" && i.href === `${BASE}/${p.id}`));
  return <>
    <PageHeader title={`Payment ${shortId(p.id)}`} description={<span className={s.row}><span className={s.mono}>{p.id}</span><CopyButton value={p.id}/></span>}
      actions={<RowMenu label="Payment actions" items={menu}/>}>
      <div className={s.row} style={{ marginTop: 10 }}><Badge status={p.status}/>{p.environment === "SANDBOX" && <TestTag/>}<span className={s.kpiValue} style={{ fontSize: 18 }}>{money(p.amount_minor, p.currency)}</span></div>
    </PageHeader>
    {p.environment === "SANDBOX" && <Callout tone="warn">Sandbox TEST DATA. This payment never changes a subscription and is excluded from revenue analytics.</Callout>}
    <div className={s.split}>
      <Card title="Transaction"><DL items={[["Internal transaction ID", <span key="i" className={s.mono}>{p.id}</span>], ["Gateway reference", p.gateway_reference ? <span key="g" className={s.mono}>{p.gateway_reference}</span> : "—"],
        ["External reference", p.external_reference], ["Gateway", p.gateway === "SAFEPAY" ? "Safepay (sandbox)" : "Offline — owner verified"], ["Method", title(p.method)],
        ["Business", <Link key="b" href={`/platform-admin/businesses/${p.organization_id}`}>{p.business_name}</Link>], ["Subscription plan", p.plan_name],
        ["Invoice", <Link key="inv" href={`/platform-admin/invoices/${p.invoice_id}`}>{p.invoice_number ?? "Draft"}</Link>], ["Amount", money(p.amount_minor, p.currency)],
        ["Invoice tax", money(p.tax_minor, p.currency)], ["Invoice discount", money(p.discount_minor, p.currency)], ["Refunded", money(p.refunded_minor, p.currency)],
        ["Created", date(p.created_at, true)], ["Settled", date(p.succeeded_at, true)], ["Funds received", date(p.received_at, true)],
        ["Gateway status", p.gateway_state], ["Failure reason", p.failure_reason]]}/>
        <p className={s.help} style={{ marginBottom: 0 }}>Card details are never received or stored by ZYRO.</p></Card>
      <div className={s.stack}>
        <Card title="Refunds" flush>{!p.refunds.length ? <p className={s.muted} style={{ padding: 18, margin: 0 }}>No refunds.</p> : <ul className={s.list}>{p.refunds.map(r => <li key={r.id} className={s.listItem}>
          <span className={s.cellMain}><strong className={s.tabular}>{money(r.amount_minor, p.currency)}</strong><span>{r.reason}{r.external_reference ? ` · ${r.external_reference}` : ""}</span></span><span className={s.faint} style={{ fontSize: 12 }}>{date(r.created_at, true)}</span></li>)}</ul>}</Card>
        <Card title="Gateway events" flush>{!p.gateway_events.length ? <p className={s.muted} style={{ padding: 18, margin: 0 }}>No gateway events.</p> : <ul className={s.list}>{p.gateway_events.map((e, i) => <li key={i} className={s.listItem}>
          <span className={s.cellMain}><strong style={{ fontWeight: 500 }}>{title(e.outcome)}</strong><span>{title(e.source)}{e.event_type ? ` · ${e.event_type}` : ""}{e.verified_state ? ` · ${e.verified_state}` : ""}{e.signature_valid === false ? " · invalid signature" : ""}</span></span>
          <span className={s.faint} style={{ fontSize: 12 }}>{date(e.received_at, true)}</span></li>)}</ul>}</Card>
        {p.gateway === "SAFEPAY" && p.gateway_reference && ["PENDING", "PROCESSING"].includes(p.status) && <ActionDialog intent="payment.check" hidden={{ tracker: p.gateway_reference }} title="Check payment status"
          description="Fetches the authoritative state from Safepay and records it." submitLabel="Check now" trigger={{ label: "Check status with Safepay", variant: "primary", icon: <RefreshCcw size={15}/> }}/>}
      </div>
    </div>
  </>;
}
