import Link from "next/link";
import { formatMoney } from "@/lib/money/calculate";
import { paymentReportRequest, readPaymentReports } from "./payment-reports";
import { PaymentReportForm, RetractReportForm } from "./payment-report-form";
import styles from "./businesses.module.css";

const date = (value: string) => new Intl.DateTimeFormat("en-PK", {
  timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short",
}).format(new Date(value));

export async function PlatformPayments({ search, page }: { search?: string; page?: string }) {
  const request = paymentReportRequest(search, page);
  const result = await readPaymentReports(request.query, request.currentPage);
  if (result.error) return <p role="alert" className={styles.notice}>{result.error}</p>;
  const link = (number: number) => `/platform-admin/payments?${new URLSearchParams({ ...(request.query ? { search: request.query } : {}), page: String(number) })}`;
  return <div>
    <p className={styles.intro}>Internal reports of payments made to ZYRO for subscriptions. These records are entered by the Platform Owner and are <strong>not proof of settlement</strong>. No gateway, bank verification, automatic billing, or paid activation is connected.</p>
    <PaymentReportForm/>
    <div className={styles.summary}><strong>{result.total.toLocaleString("en-PK")} {result.total === 1 ? "reported transaction" : "reported transactions"}</strong><span className={styles.muted}>Showing page {request.currentPage}</span></div>
    <form className={styles.toolbar} action="/platform-admin/payments" method="get">
      <label>Find a reported payment<input type="search" name="search" maxLength={100} defaultValue={request.query} placeholder="Business name or external reference"/></label>
      <button className="button" type="submit">Search</button>
    </form>
    {!result.reports.length ? <p className={styles.notice}>{request.query ? "No reports match this search." : "No subscription payment reports have been recorded."}</p>
      : <div className="table-wrap"><table><thead><tr><th>Date · PKT</th><th>Business</th><th>Plan at report time</th><th>Method</th><th>External reference</th><th>Amount</th><th>State</th><th>Correction</th></tr></thead>
      <tbody>{result.reports.map(report => <tr key={report.id}>
        <td>{date(report.created_at)}</td>
        <td><Link href={`/platform-admin/businesses/${report.organization_id}`}>{report.organization_name}</Link></td>
        <td>{report.plan_name}</td><td>{report.method.replaceAll("_", " ")}</td>
        <td>{report.external_reference}</td><td>{report.currency === "PKR" ? formatMoney(BigInt(report.amount_minor)) : "Currency unavailable"}</td>
        <td><span className={styles.badge}>{report.retracted_at ? "Retracted" : "Reported · unverified"}</span>{report.retracted_at && <small> {date(report.retracted_at)}</small>}</td>
        <td>{report.retracted_at ? <span>{report.retraction_reason}</span> : <RetractReportForm id={report.id}/>}</td>
      </tr>)}</tbody></table></div>}
    <nav className={styles.nav} aria-label="Payment report pages">
      {request.currentPage > 1 && <Link href={link(request.currentPage - 1)}>Previous page</Link>}
      {request.currentPage * 20 < result.total && <Link href={link(request.currentPage + 1)}>Next page</Link>}
    </nav>
  </div>;
}
