import Link from "next/link";
import { activityRequest, readPlatformActivity } from "./activity";
import styles from "./businesses.module.css";

const sourceLabel: Record<string, string> = {
  platform: "Platform setting", subscription: "Subscription", workspace: "Business operation",
  payment_report: "Payment report",
};

export async function PlatformActivity({ search, page }: { search?: string; page?: string }) {
  const request = activityRequest(search, page);
  const result = await readPlatformActivity(request.search, request.page);
  if (result.error) return <p role="alert" className={styles.notice}>{result.error}</p>;
  const link = (number: number) => `/platform-admin/audit-logs?${new URLSearchParams({
    ...(request.search ? { search: request.search } : {}), page: String(number),
  })}`;
  return <div>
    <p className={styles.intro}>A chronological record of platform plan and trial changes, subscription events, reported payments, and business operations. Earlier changes made before platform auditing was enabled cannot be reconstructed.</p>
    <div className={styles.summary}><strong>{result.total.toLocaleString("en-PK")} recorded events</strong>
      <span className={styles.muted}>Latest first · page {request.page}</span></div>
    <form className={styles.toolbar} action="/platform-admin/audit-logs" method="get">
      <label>Search by action or business<input name="search" type="search" maxLength={100} defaultValue={request.search} placeholder="e.g. plan.updated or business name"/></label>
      <button className="button" type="submit">Search activity</button>
    </form>
    {!result.activities.length ? <p className={styles.notice}>{request.search ? "No activity matches this search." : "No activity has been recorded."}</p>
      : <div className="table-wrap"><table><thead><tr><th>Date and time</th><th>Area</th><th>Action</th><th>Business</th><th>Actor</th></tr></thead>
        <tbody>{result.activities.map(entry => <tr key={`${entry.source}-${entry.event_id}-${entry.event}`}>
          <td>{new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.created_at))}</td>
          <td><span className={styles.badge}>{sourceLabel[entry.source] ?? entry.source}</span></td>
          <td>{entry.event.replaceAll("_", " ").replaceAll(".", " · ")}{entry.details &&
            <details className={styles.auditDetails}><summary>View recorded changes</summary><pre>{JSON.stringify(entry.details, null, 2)}</pre></details>}</td>
          <td>{entry.organization_id ? <Link href={`/platform-admin/businesses/${entry.organization_id}`}>{entry.organization_name ?? "Business record"}</Link> : "Platform"}</td>
          <td>{entry.actor_id ? <Link href={`/platform-admin/users/${entry.actor_id}`}>View account</Link> : "System"}</td>
        </tr>)}</tbody></table></div>}
    <nav className={styles.nav} aria-label="Activity pages">
      {request.page > 1 && <Link href={link(request.page - 1)}>Previous page</Link>}
      {request.page * 25 < result.total && <Link href={link(request.page + 1)}>Next page</Link>}
    </nav>
  </div>;
}
