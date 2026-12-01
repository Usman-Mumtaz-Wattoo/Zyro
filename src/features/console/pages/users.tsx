import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, Download, Eye, KeyRound, LogOut, MailCheck, RotateCcw, Search, ShieldCheck, Users } from "lucide-react";
import { dateParam, filters, isUuid, PAGE_SIZE, pageParam, param, read, type Paged, type Params } from "../data";
import { count, date, eventLabel, initials, shortId, title } from "../format";
import { ActionDialog, AutoSubmitSelect, CopyButton, RowMenu, type MenuItem } from "../client";
import { Badge, Callout, Card, Cell, cx, DL, EmptyState, ErrorState, href, PageHeader, Pager, SortHeader, Tabs, styles as s } from "../ui";
import { Reason } from "./dialogs";

type Row = { id: string; email: string | null; name: string | null; created_at: string; last_sign_in_at: string | null; email_confirmed: boolean; mfa_enabled: boolean;
  status: string; platform_owner: boolean; organization_id: string | null; organization_name: string | null; role: string | null; memberships: number };
const BASE = "/platform-admin/users";

function userMenu(u: { id: string; email: string | null; status: string; platform_owner: boolean }): MenuItem[] {
  const items: MenuItem[] = [{ kind: "link", label: "View profile", href: `${BASE}/${u.id}`, icon: <Eye size={15}/> }];
  if (u.platform_owner) return items;
  const who = u.email ?? shortId(u.id);
  items.push(
    { kind: "link", label: "Review memberships", href: `${BASE}/${u.id}?tab=organizations`, icon: <Users size={15}/> },
    { kind: "dialog", label: "Send password reset", icon: <MailCheck size={15}/>, disabled: !u.email, dialog: { intent: "user.password_reset", title: "Send password reset email?",
      description: `Supabase Auth will email a recovery link to ${who}. ZYRO never sees or sets the password.`, submitLabel: "Send reset email", hidden: { id: u.id }, icon: <KeyRound size={16}/> } },
    { kind: "dialog", label: "Revoke sessions", icon: <LogOut size={15}/>, dialog: { intent: "user.revoke_sessions", title: "Revoke all sessions?", danger: true,
      description: `Signs ${who} out on every device. Already-issued access tokens stay valid until they expire (Auth JWT lifetime).`, submitLabel: "Revoke sessions", hidden: { id: u.id }, children: <Reason/> } },
    { kind: "separator" },
    u.status === "SUSPENDED"
      ? { kind: "dialog", label: "Reactivate account", icon: <RotateCcw size={15}/>, dialog: { intent: "user.status", title: "Reactivate account?", description: `${who} will be able to sign in again.`,
          submitLabel: "Reactivate", hidden: { id: u.id, status: "ACTIVE" }, children: <Reason/> } }
      : { kind: "dialog", label: "Suspend account", icon: <Ban size={15}/>, danger: true, dialog: { intent: "user.status", title: "Suspend account?", danger: true,
          description: `${who} is signed out everywhere and blocked from signing in. Business data and memberships are unchanged.`, submitLabel: "Suspend account",
          hidden: { id: u.id, status: "SUSPENDED" }, confirmText: u.email ?? u.id, confirmLabel: "Type the user's email to confirm", children: <Reason/> } },
  );
  return items;
}

export async function UsersPage({ sp }: { sp: Params }) {
  const page = pageParam(sp);
  const f = filters({ search: param(sp, "search"), status: param(sp, "status", ["ACTIVE", "SUSPENDED", "UNCONFIRMED"]), mfa: param(sp, "mfa", ["true", "false"]),
    role: param(sp, "role", ["OWNER", "MANAGER", "CASHIER", "INVENTORY_MANAGER", "ACCOUNTANT"]), organization_id: isUuid(param(sp, "organization")) ? param(sp, "organization") : undefined,
    from: dateParam(sp, "from"), to: dateParam(sp, "to") });
  const sort = param(sp, "sort", ["email", "created_at", "last_sign_in_at"]) ?? "created_at";
  const result = await read<Paged<Row>>("platform_users", { p_filters: f, p_sort: sort, p_desc: sp.dir !== "asc", p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE });
  const anyFilter = Object.keys(f).length > 0;
  return <>
    <PageHeader title="Users" description="All ZYRO accounts across businesses. Passwords, recovery codes, MFA secrets and tokens are never displayed."
      actions={<a className={cx(s.btn, s.secondary)} href={href("/platform-admin/export/users", sp, { page: null })}><Download size={15}/>Export CSV</a>}/>
    <Card flush>
      <form className={s.toolbar} action={BASE} method="get">
        <div className={s.searchBox}><Search size={15}/><input className={s.input} type="search" name="search" defaultValue={f.search} placeholder="Name, email or user ID" maxLength={100} aria-label="Search users"/></div>
        <AutoSubmitSelect name="status" defaultValue={f.status ?? ""} aria-label="Status"><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="UNCONFIRMED">Email unconfirmed</option></AutoSubmitSelect>
        <AutoSubmitSelect name="role" defaultValue={f.role ?? ""} aria-label="Role"><option value="">All roles</option>{["OWNER", "MANAGER", "CASHIER", "INVENTORY_MANAGER", "ACCOUNTANT"].map(r => <option key={r} value={r}>{title(r)}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="mfa" defaultValue={f.mfa ?? ""} aria-label="MFA"><option value="">MFA: any</option><option value="true">MFA enabled</option><option value="false">MFA not enabled</option></AutoSubmitSelect>
        <input className={s.input} type="date" name="from" defaultValue={f.from} aria-label="Registered from" title="Registered from"/>
        <input className={s.input} type="date" name="to" defaultValue={f.to} aria-label="Registered to" title="Registered to"/>
        {f.organization_id && <input type="hidden" name="organization" value={f.organization_id}/>}
        <button className={cx(s.btn, s.secondary)}>Apply</button>
        {anyFilter && <Link className={cx(s.btn, s.ghost)} href={BASE}>Clear</Link>}
      </form>
      {result.error ? <ErrorState message={result.error} retryHref={BASE}/> : !result.data?.rows.length
        ? <EmptyState icon={<Users size={18}/>} title={anyFilter ? "No users match these filters" : "No users yet"}/>
        : <><div className={s.tableWrap}><table className={s.table}>
          <thead><tr><SortHeader label="User" field="email" sp={sp} base={BASE} defaultDesc={false}/><th>Organization</th><th>Role</th><th>Status</th><th>Email</th><th>MFA</th>
            <SortHeader label="Last login" field="last_sign_in_at" sp={sp} base={BASE}/><SortHeader label="Registered" field="created_at" sp={sp} base={BASE}/><th aria-label="Actions"/></tr></thead>
          <tbody>{result.data.rows.map(u => <tr key={u.id}>
            <td><span className={s.withAvatar}><span className={s.avatar}>{initials(u.name ?? u.email)}</span><Cell title={u.name ?? u.email ?? "No email"} sub={u.name ? u.email : <span className={s.mono}>{shortId(u.id)}</span>} href={`${BASE}/${u.id}`}/></span></td>
            <td>{u.platform_owner ? <Badge tone="indigo" label="Platform owner" plain/> : u.organization_id ? <Link href={`/platform-admin/businesses/${u.organization_id}`}>{u.organization_name}</Link> : <span className={s.muted}>None</span>}
              {u.memberships > 1 && <span className={s.muted}> +{u.memberships - 1}</span>}</td>
            <td>{u.role ? title(u.role) : "—"}</td>
            <td><Badge status={u.status}/></td>
            <td>{u.email_confirmed ? <Badge tone="green" label="Verified"/> : <Badge tone="amber" label="Unverified"/>}</td>
            <td>{u.mfa_enabled ? <Badge tone="green" label="Enabled"/> : <Badge tone="gray" label="Off"/>}</td>
            <td>{date(u.last_sign_in_at, true)}</td><td>{date(u.created_at)}</td>
            <td className={s.right}><RowMenu items={userMenu(u)}/></td>
          </tr>)}</tbody></table></div>
          <Pager total={result.data.total} page={page} pageSize={PAGE_SIZE} sp={sp} base={BASE}/></>}
    </Card>
  </>;
}

type Detail = {
  user: { id: string; email: string | null; phone: string | null; name: string | null; avatar_url: string | null; created_at: string; last_sign_in_at: string | null; email_confirmed: boolean; banned: boolean; platform_owner: boolean; platform_role: string | null };
  status: { status: string; reason?: string | null; changed_at?: string };
  security: { mfa_factors: { type: string; status: string; created_at: string }[]; active_sessions: number; sessions: { created_at: string; updated_at: string | null; aal: string | null }[] };
  memberships: { organization_id: string; organization_name: string; role: string; active: boolean; joined_at: string; branches: string[] }[];
  activity: { source: string; event: string; created_at: string; organization_id: string | null }[];
  auth_events: { action: string; created_at: string; ip: string | null }[] | null;
};

export async function UserDetailPage({ id, sp }: { id: string; sp: Params }) {
  if (!isUuid(id)) notFound();
  const detail = await read<Detail>("platform_user_detail", { p_user: id });
  if (detail.error) return <><PageHeader title="User"/><Card><ErrorState message={detail.error}/></Card></>;
  if (!detail.data) notFound();
  const d = detail.data; const u = d.user;
  const status = u.banned || d.status.status === "SUSPENDED" ? "SUSPENDED" : u.email_confirmed ? "ACTIVE" : "UNCONFIRMED";
  const tab = param(sp, "tab", ["personal", "organizations", "security", "activity"]) ?? "personal";
  const menu = userMenu({ id: u.id, email: u.email, status, platform_owner: u.platform_owner }).filter(i => !(i.kind === "link" && i.href === `${BASE}/${u.id}`));
  return <>
    <PageHeader title={u.name ?? u.email ?? "User"} description={<span className={s.row}><span className={s.mono}>{u.id}</span><CopyButton value={u.id} label="Copy user ID"/></span>}
      actions={u.platform_owner ? <Badge tone="indigo" label="Platform owner — managed outside this page" plain/> : <>
        {menu.filter((i): i is Extract<MenuItem, { kind: "dialog" }> => i.kind === "dialog" && i.label === "Send password reset").map(i => <ActionDialog key={i.label} {...i.dialog} trigger={{ label: "Password reset", icon: <MailCheck size={15}/> }}/>)}
        <RowMenu label="More actions" items={menu}/></>}>
      <div className={s.row} style={{ marginTop: 10 }}><Badge status={status}/>{d.security.mfa_factors.some(f => f.status === "verified") ? <Badge tone="green" label="MFA enabled"/> : <Badge tone="gray" label="MFA off"/>}</div>
    </PageHeader>
    {status === "SUSPENDED" && <Callout tone="warn">This account is suspended{d.status.reason ? ` — ${d.status.reason}` : ""}. Sign-in and token refresh are blocked by Supabase Auth.</Callout>}
    <Tabs items={[["personal", "Personal information"], ["organizations", "Organization membership"], ["security", "Security"], ["activity", "Activity"]].map(([k, l]) => ({ href: `${BASE}/${id}?tab=${k}`, label: l, active: tab === k, count: k === "organizations" ? d.memberships.length : undefined }))}/>
    {tab === "personal" && <Card title="Personal information"><DL items={[["Name", u.name], ["Email", u.email], ["Phone", u.phone], ["User ID", <span key="i" className={s.mono}>{u.id}</span>],
      ["Created", date(u.created_at, true)], ["Last sign-in", date(u.last_sign_in_at, true)], ["Email verification", u.email_confirmed ? "Verified" : "Not verified"],
      ["Platform role", u.platform_owner ? "Platform owner (Super Admin)" : u.platform_role ? title(u.platform_role) : "None"]]}/></Card>}
    {tab === "organizations" && <Card title="Organization memberships" flush>{!d.memberships.length ? <EmptyState title="No memberships" body="This account does not belong to any business."/>
      : <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Organization</th><th>Role</th><th>Branch assignment</th><th>Membership</th><th>Joined</th></tr></thead>
        <tbody>{d.memberships.map(m => <tr key={m.organization_id}><td><Cell title={m.organization_name} href={`/platform-admin/businesses/${m.organization_id}`}/></td><td>{title(m.role)}</td>
          <td className={s.wrap}>{m.role === "OWNER" ? "All branches" : m.branches.join(", ") || <span className={s.muted}>None</span>}</td>
          <td><Badge status={m.active ? "ACTIVE" : "SUSPENDED"} label={m.active ? "Active" : "Inactive"}/></td><td>{date(m.joined_at)}</td></tr>)}</tbody></table></div>}
      <div style={{ padding: "12px 18px", borderTop: "1px solid var(--c-border)" }}><p className={s.help} style={{ margin: 0 }}>Staff invitations are single-use links shared by business owners; ZYRO stores only a token digest, so invitations cannot be resent from here.</p></div></Card>}
    {tab === "security" && <div className={s.grid2}>
      <Card title="Authentication" description="Only factor types and states are shown — never secrets."><DL items={[["Email verification", u.email_confirmed ? "Verified" : "Not verified"],
        ["MFA factors", d.security.mfa_factors.length ? d.security.mfa_factors.map(f => `${f.type.toUpperCase()} · ${f.status}`).join(", ") : "None enrolled"],
        ["Active sessions", count(d.security.active_sessions)], ["Last sign-in", date(u.last_sign_in_at, true)]]}/>
        {!u.platform_owner && <div className={s.row} style={{ marginTop: 16 }}>{menu.filter((i): i is Extract<MenuItem, { kind: "dialog" }> => i.kind === "dialog" && i.label === "Revoke sessions").map(i =>
          <ActionDialog key={i.label} {...i.dialog} trigger={{ label: "Revoke all sessions", variant: "dangerOutline", size: "sm", icon: <LogOut size={14}/> }}/>)}</div>}</Card>
      <Card title="Sessions" flush>{!d.security.sessions.length ? <EmptyState icon={<ShieldCheck size={18}/>} title="No sessions"/> : <div className={s.tableWrap}><table className={s.table}>
        <thead><tr><th>Started</th><th>Last refreshed</th><th>Assurance</th></tr></thead>
        <tbody>{d.security.sessions.map((x, i) => <tr key={i}><td>{date(x.created_at, true)}</td><td>{date(x.updated_at, true)}</td><td>{x.aal?.toUpperCase() ?? "—"}</td></tr>)}</tbody></table></div>}</Card>
      <Card title="Recent authentication events" flush className={s.full}>{d.auth_events === null ? <p className={s.muted} style={{ padding: 18, margin: 0 }}>Supabase Auth audit entries are not available to the database role in this project.</p>
        : !d.auth_events.length ? <EmptyState title="No authentication events recorded"/> : <div className={s.tableWrap}><table className={s.table}>
          <thead><tr><th>Event</th><th>Time</th><th>IP address</th></tr></thead>
          <tbody>{d.auth_events.map((e, i) => <tr key={i}><td>{title(e.action)}</td><td>{date(e.created_at, true)}</td><td className={s.mono}>{e.ip ?? "—"}</td></tr>)}</tbody></table></div>}</Card>
    </div>}
    {tab === "activity" && <Card title="Activity" flush>{!d.activity.length ? <EmptyState title="No activity recorded"/> : <ul className={s.list}>{d.activity.map((a, i) => <li key={i} className={s.listItem}>
      <span className={s.cellMain}><strong style={{ fontWeight: 500 }}>{eventLabel(a.event)}</strong><span>{a.source === "platform" ? "Platform" : "Business operation"}</span></span>
      <span className={s.faint} style={{ fontSize: 12 }}>{date(a.created_at, true)}</span></li>)}</ul>}</Card>}
  </>;
}
