import Link from "next/link";
import { notFound } from "next/navigation";
import { directoryRequest, readBusinessDirectory } from "./business-directory";
import styles from "./businesses.module.css";

const date = (value: string) => new Intl.DateTimeFormat("en-PK", {
  timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short",
}).format(new Date(value));

export async function Businesses({ search, page, id }: { search?: string; page?: string; id?: string }) {
  const request = directoryRequest(search, page, id);
  if (!request.validId) notFound();
  const result = await readBusinessDirectory(id ? "" : request.query, request.currentPage, request.organization ?? undefined);
  if (result.error) return <p role="alert" className={styles.notice}>{result.error}</p>;

  if (id) {
    const business = result.businesses[0];
    if (!business) notFound();
    return <div>
      <Link className={styles.back} href="/platform-admin/businesses">← All businesses</Link>
      <p className={styles.intro}>Registration and active resource counts for {business.name}. Business data remains managed through its existing tenant permissions.</p>
      <dl className={styles.detail}>
        <div><dt>Business name</dt><dd>{business.name}</dd></div>
        <div><dt>Business ID</dt><dd>{business.id}</dd></div>
        <div><dt>Registered</dt><dd>{date(business.created_at)}</dd></div>
        <div><dt>Currency</dt><dd>{business.currency}</dd></div>
        <div><dt>Active branches</dt><dd>{business.branches}</dd></div>
        <div><dt>Active staff</dt><dd>{business.staff}</dd></div>
        <div><dt>Active products</dt><dd>{business.products}</dd></div>
        <div><dt>Subscription</dt><dd>{business.subscription_status ?? "Not enrolled"}</dd></div>
        {business.plan_name && <div><dt>Plan</dt><dd>{business.plan_name}</dd></div>}
        {business.billing_interval && <div><dt>Billing interval</dt><dd>{business.billing_interval}</dd></div>}
      </dl>
      <section className={styles.section}><h2>Branches</h2>
        {!business.branch_details?.length ? <p>No branches recorded.</p> : <ul>{business.branch_details.map(branch => <li key={branch.id}>{branch.name} · {branch.active ? "Active" : "Inactive"}</li>)}</ul>}
      </section>
      <section className={styles.section}><h2>Active team by role</h2>
        {!business.staff_roles || !Object.keys(business.staff_roles).length ? <p>No active staff recorded.</p> : <ul>{Object.entries(business.staff_roles).map(([role, count]) => <li key={role}>{role.replaceAll("_", " ")} · {count}</li>)}</ul>}
      </section>
    </div>;
  }

  const link = (number: number) => `/platform-admin/businesses?${new URLSearchParams({ ...(request.query ? { search: request.query } : {}), page: String(number) })}`;
  return <div>
    <p className={styles.intro}>Explore registered businesses and their actual branch, team, product, and subscription records.</p>
    <form className={styles.toolbar} action="/platform-admin/businesses" method="get">
      <label>Find a business<input type="search" name="search" maxLength={100} defaultValue={request.query} placeholder="Search by business name"/></label>
      <button className="button" type="submit">Search</button>
    </form>
    <div className={styles.summary}><strong>{result.total.toLocaleString("en-PK")} {result.total === 1 ? "business" : "businesses"}</strong><span className={styles.muted}>Showing page {request.currentPage}</span></div>
    {!result.businesses.length ? <p className={styles.notice}>{request.query ? "No businesses match this search." : "No businesses have registered yet."}</p> :
      <div className={styles.grid}>{result.businesses.map(business => <Link className={styles.card} key={business.id} href={`/platform-admin/businesses/${business.id}`}>
        <div><h2>{business.name}</h2><small>Registered {date(business.created_at)}</small></div>
        <span className={styles.badge}>{business.subscription_status ? `${business.plan_name ?? "Subscription"} · ${business.subscription_status}` : "Not enrolled"}</span>
        <div className={styles.metrics}>
          <div><strong>{business.branches}</strong><span>Branches</span></div>
          <div><strong>{business.staff}</strong><span>Staff</span></div>
          <div><strong>{business.products}</strong><span>Products</span></div>
        </div>
      </Link>)}</div>}
    <nav className={styles.nav} aria-label="Business pages">
      {request.currentPage > 1 && <Link href={link(request.currentPage - 1)}>Previous page</Link>}
      {request.currentPage * 20 < result.total && <Link href={link(request.currentPage + 1)}>Next page</Link>}
    </nav>
  </div>;
}
