import Link from "next/link";
import { notFound } from "next/navigation";
import { userDirectoryRequest, readUserDirectory } from "./user-directory";
import styles from "./businesses.module.css";

const date = (value: string | null) => value ? new Intl.DateTimeFormat("en-PK", {
  timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short",
}).format(new Date(value)) : "Not recorded";

export async function PlatformUsers({ search, page, id }: { search?: string; page?: string; id?: string }) {
  const request = userDirectoryRequest(search, page, id);
  if (!request.validId) notFound();
  const result = await readUserDirectory(id ? "" : request.query, request.currentPage, request.user ?? undefined);
  if (result.error) return <p role="alert" className={styles.notice}>{result.error}</p>;

  if (id) {
    const user = result.users[0];
    if (!user) notFound();
    return <div>
      <Link className={styles.back} href="/platform-admin/users">← All users</Link>
      <p className={styles.intro}>Account and organization access recorded for this user. Invitations, role changes, and branch access remain managed through the business Team Access page.</p>
      <dl className={styles.detail}>
        <div><dt>Email</dt><dd>{user.email ?? "No email address"}</dd></div>
        <div><dt>User ID</dt><dd>{user.id}</dd></div>
        <div><dt>Email confirmation</dt><dd>{user.email_confirmed ? "Confirmed" : "Not confirmed"}</dd></div>
        <div><dt>Registered</dt><dd>{date(user.created_at)}</dd></div>
        <div><dt>Last sign-in</dt><dd>{date(user.last_sign_in_at)}</dd></div>
        <div><dt>Platform role</dt><dd>{user.platform_owner ? "Platform owner" : "None"}</dd></div>
        <div><dt>Active businesses</dt><dd>{user.active_businesses}</dd></div>
      </dl>
      <section className={styles.section}><h2>Business memberships</h2>
        {!user.memberships?.length ? <p>No business memberships recorded.</p> : <ul>{user.memberships.map(membership =>
          <li key={membership.organization_id}>
            <Link href={`/platform-admin/businesses/${membership.organization_id}`}>{membership.organization_name}</Link>
            {` · ${membership.role.replaceAll("_", " ")} · ${membership.active ? "Active" : "Inactive"}`}
            {membership.role === "OWNER" ? " · All branches" : membership.branches.length
              ? ` · Assigned branches: ${membership.branches.map(branch => branch.name).join(", ")}`
              : " · No active branch assignments"}
          </li>)}</ul>}
      </section>
    </div>;
  }

  const link = (number: number) => `/platform-admin/users?${new URLSearchParams({ ...(request.query ? { search: request.query } : {}), page: String(number) })}`;
  return <div>
    <p className={styles.intro}>Find real ZYRO accounts and review their confirmed email status, activity, and business access. Account credentials and MFA details are never shown.</p>
    <form className={styles.toolbar} action="/platform-admin/users" method="get">
      <label>Find a user<input type="search" name="search" maxLength={100} defaultValue={request.query} placeholder="Search email or user ID"/></label>
      <button className="button" type="submit">Search</button>
    </form>
    <div className={styles.summary}><strong>{result.total.toLocaleString("en-PK")} {result.total === 1 ? "account" : "accounts"}</strong><span className={styles.muted}>Showing page {request.currentPage}</span></div>
    {!result.users.length ? <p className={styles.notice}>{request.query ? "No users match this search." : "No user accounts were found."}</p> :
      <div className={styles.grid}>{result.users.map(user => <Link className={styles.card} key={user.id} href={`/platform-admin/users/${user.id}`}>
        <div><h2>{user.email ?? "Account without email"}</h2><small>Registered {date(user.created_at)}</small></div>
        <span className={styles.badge}>{user.platform_owner ? "Platform owner" : user.email_confirmed ? "Email confirmed" : "Email not confirmed"}</span>
        <div className={styles.userMetrics}>
          <div><strong>{user.active_businesses}</strong><span>Businesses</span></div>
          <div><strong>{user.last_sign_in_at ? "Yes" : "No"}</strong><span>Signed in</span></div>
        </div>
      </Link>)}</div>}
    <nav className={styles.nav} aria-label="User pages">
      {request.currentPage > 1 && <Link href={link(request.currentPage - 1)}>Previous page</Link>}
      {request.currentPage * 20 < result.total && <Link href={link(request.currentPage + 1)}>Next page</Link>}
    </nav>
  </div>;
}
