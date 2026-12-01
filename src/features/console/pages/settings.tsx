import Link from "next/link";
import { Activity, KeyRound, LogOut, PlugZap, ShieldCheck, UserPlus } from "lucide-react";
import { requireOwner } from "@/features/platform/access";
import { param, read, timedRead, type Params } from "../data";
import { date, title } from "../format";
import { safepayStatus } from "../safepay";
import { sectionById } from "../settings-schema";
import { ActionButton, ActionDialog, InlineForm } from "../client";
import { Badge, Callout, Card, cx, DL, EmptyState, ErrorState, PageHeader, styles as s } from "../ui";
import { Field, Reason } from "./dialogs";
import { SettingFields } from "./setting-fields";

type Settings = Record<string, { value: Record<string, unknown>; updated_at: string }>;
type Roles = { owner: { user_id: string; email: string; active: boolean; updated_at: string } | null; admins: { user_id: string; email: string; role: string; active: boolean; granted_at: string; revoked_at: string | null; mfa: boolean }[] };
type Health = { database_time: string; database_version: string; migrations: number; last_billing_cycle: string | null; last_gateway_event: string | null; audit_events_24h: number; warnings_24h: number; rls_disabled_tables: string[] };

const TABS: [string, string][] = [["account", "Account"], ["general", "General"], ["branding", "Branding"], ["security", "Security"], ["admins", "Administrators"], ["email", "Email"],
  ["notifications", "Notifications"], ["billing", "Billing"], ["payments", "Payments"], ["tax", "Tax"], ["health", "System health"], ["legal", "Legal"], ["danger", "Danger zone"]];
const SECTION_TABS = ["general", "branding", "security", "email", "notifications", "billing", "tax", "legal"];
const SENSITIVE = ["security"];

export async function SettingsPage({ sp }: { sp: Params }) {
  const tab = param(sp, "tab", TABS.map(t => t[0])) ?? "general";
  const { client, user } = await requireOwner();
  const settings = await read<Settings>("platform_settings_read");
  if (settings.error) return <><PageHeader title="Settings"/><Card><ErrorState message={settings.error}/></Card></>;
  const values = (id: string) => settings.data?.[id]?.value ?? {};
  return <>
    <PageHeader title="Settings" description="Platform configuration. Secrets (SMTP passwords, gateway keys) live only in server environment variables or Supabase — never in this database."/>
    <div className={s.split} style={{ gridTemplateColumns: "220px minmax(0, 1fr)" }}>
      <nav aria-label="Settings sections" className={cx(s.card, s.subNav)}>
        {TABS.map(([key, label]) => <Link key={key} href={`/platform-admin/settings?tab=${key}`} className={cx(s.subNavItem, tab === key && s.subNavActive, key === "danger" && s.subNavDanger)} aria-current={tab === key ? "page" : undefined}>{label}</Link>)}
      </nav>
      <div className={s.stack}>
        {SECTION_TABS.includes(tab) && (() => { const sec = sectionById(tab)!; return <Card title={sec.title} description={<>{sec.description}{settings.data?.[tab] && <> · Last saved {date(settings.data[tab].updated_at, true)}</>}</>}>
          {sec.warning && <div style={{ marginBottom: 14 }}><Callout tone="warn">{sec.warning}</Callout></div>}
          {tab === "security" && <div style={{ marginBottom: 14 }}><Callout icon={<ShieldCheck size={15}/>}>Platform-owner access always requires a verified authenticator (AAL2) and a live Auth session. This cannot be turned off from any setting.</Callout></div>}
          <InlineForm intent="settings.save" hidden={{ section: tab }} confirmText={SENSITIVE.includes(tab) ? "CONFIRM" : undefined}>
            <SettingFields fields={sec.fields} values={values(tab)}/>
            {tab === "email" && <p className={s.help} style={{ margin: 0 }}>To test delivery, send yourself a password reset from Users or use “Send test to myself” on Trial Configuration. SMTP is configured in Supabase → Authentication → SMTP.</p>}
          </InlineForm></Card>; })()}

        {tab === "account" && <Card title="Platform owner account"><DL items={[["Email", user.email], ["User ID", <span key="i" className={s.mono}>{user.id}</span>],
          ["Authenticator", user.factors?.some(f => f.status === "verified") ? "TOTP verified" : "Not enrolled"], ["Session assurance", "AAL2 (verified for this request)"],
          ["Last sign-in", date(user.last_sign_in_at, true)]]}/>
          <div className={s.row} style={{ marginTop: 16 }}><Link className={cx(s.btn, s.secondary, s.sm)} href={`/platform-admin/users/${user.id}?tab=security`}><KeyRound size={14}/>Active sessions</Link>
            <Link className={cx(s.btn, s.secondary, s.sm)} href="/account/update-password">Change password</Link></div></Card>}

        {tab === "admins" && <AdminsTab/>}
        {tab === "payments" && <PaymentsTab values={values("payments")}/>}
        {tab === "health" && <HealthTab client={client}/>}
        {tab === "danger" && <DangerTab values={values("operations")}/>}
      </div>
    </div>
  </>;
}

async function AdminsTab() {
  const roles = await read<Roles>("platform_admin_roles_list");
  if (roles.error) return <Card><ErrorState message={roles.error}/></Card>;
  const r = roles.data!;
  return <>
    <Callout>Delegated roles are enforced server-side by <span className={s.mono}>private.platform_can()</span> (AAL2 + verified factor + role permission). Console sign-in is currently limited to the platform owner; delegated administrators are prepared for a future release and cannot sign in yet.</Callout>
    <Card title="Administrators" actions={<ActionDialog intent="admin.role" title="Grant administrator role" submitLabel="Grant role" icon={<UserPlus size={16}/>} danger
      description="Grants scoped platform permissions to a confirmed user. Recorded as a critical audit event." trigger={{ label: "Grant role", size: "sm", variant: "primary", icon: <UserPlus size={14}/> }}>
      <Field label="User ID" required help="Copy from the user's profile."><input className={s.input} name="id" required pattern="[0-9a-fA-F-]{36}"/></Field>
      <Field label="Role" required><select className={s.select} name="role"><option value="BILLING_ADMIN">Billing Admin</option><option value="SUPPORT_ADMIN">Support Admin</option><option value="ANALYST">Analyst</option><option value="SECURITY_AUDITOR">Security Auditor</option></select></Field>
      <Reason/></ActionDialog>} flush>
      <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Administrator</th><th>Role</th><th>MFA</th><th>Status</th><th>Granted</th><th aria-label="Actions"/></tr></thead><tbody>
        {r.owner && <tr><td><Link href={`/platform-admin/users/${r.owner.user_id}`}>{r.owner.email}</Link></td><td>Super Admin (platform owner)</td><td><Badge tone="green" label="Required"/></td><td><Badge status={r.owner.active ? "ACTIVE" : "SUSPENDED"}/></td><td>{date(r.owner.updated_at)}</td><td/></tr>}
        {r.admins.map(a => <tr key={a.user_id}><td><Link href={`/platform-admin/users/${a.user_id}`}>{a.email}</Link></td><td>{title(a.role)}</td><td>{a.mfa ? <Badge tone="green" label="Enrolled"/> : <Badge tone="amber" label="Not enrolled"/>}</td>
          <td><Badge status={a.active ? "ACTIVE" : "CANCELLED"} label={a.active ? "Active" : "Revoked"}/></td><td>{date(a.granted_at)}</td>
          <td className={s.right}>{a.active && <ActionDialog intent="admin.role" title={`Revoke ${a.email}?`} danger submitLabel="Revoke role" hidden={{ id: a.user_id, role: a.role, active: "false" }} description="Removes all platform permissions." trigger={{ label: "Revoke", size: "sm", variant: "dangerOutline" }}><Reason/></ActionDialog>}</td></tr>)}
      </tbody></table></div>
      {!r.admins.length && <EmptyState title="No delegated administrators" body="Roles: Billing Admin, Support Admin, Analyst, Security Auditor — each limited to its own permissions."/>}
    </Card>
    <Card title="Permission matrix" flush><div className={s.tableWrap}><table className={s.table}><thead><tr><th>Permission</th><th>Super</th><th>Billing</th><th>Support</th><th>Analyst</th><th>Auditor</th></tr></thead><tbody>
      {([["Businesses — view / manage", "✓", "view", "✓", "view", "view"], ["Users — view / manage", "✓", "—", "✓", "—", "view"], ["Subscriptions & plans", "✓", "✓", "view", "view", "—"],
        ["Invoices & payments", "✓", "✓", "view", "view", "—"], ["Revenue analytics", "✓", "✓", "—", "✓", "—"], ["Audit logs", "✓", "—", "—", "—", "✓"], ["Settings", "✓", "—", "—", "—", "—"]] as const)
        .map(row => <tr key={row[0]}>{row.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody></table></div></Card>
  </>;
}

async function PaymentsTab({ values }: { values: Record<string, unknown> }) {
  const st = safepayStatus();
  const gw = await read<{ ingest_key_configured: boolean; last_event_at: string | null }>("platform_gateway_status");
  return <>
    <Card title="Safepay sandbox" description="Live mode is disabled in this release; only SAFEPAY_SANDBOX_* variables are read."
      actions={<ActionButton intent="settings.test_safepay" size="sm" icon={<PlugZap size={14}/>}>Test connection</ActionButton>}>
      <DL items={[["Environment", <Badge key="e" tone="amber" label="Sandbox"/>], ["API key", st.apiKey ? "Configured" : "Missing"], ["Secret key", st.secretKey ? "Configured (server only)" : "Missing"],
        ["Webhook secret", st.webhookSecret ? "Configured" : "Missing"], ["Ingest key", gw.data?.ingest_key_configured ? "Registered" : st.ingestSecret ? "Set in env — not registered" : "Missing"],
        ["Supported test currency", "PKR"], ["Last webhook event", date(gw.data?.last_event_at, true)]]}/>
      <div className={s.row} style={{ marginTop: 16 }}><ActionButton intent="settings.ingest_key" variant="primary" size="sm" icon={<KeyRound size={14}/>}>{gw.data?.ingest_key_configured ? "Rotate ingest key" : "Register ingest key"}</ActionButton>
        <Link className={cx(s.btn, s.secondary, s.sm)} href="/platform-admin/payments?tab=gateway">Gateway health</Link></div>
      <p className={s.help} style={{ marginBottom: 0 }}>Required server variables: <span className={s.mono}>SAFEPAY_SANDBOX_API_KEY</span>, <span className={s.mono}>SAFEPAY_SANDBOX_SECRET_KEY</span>, <span className={s.mono}>SAFEPAY_SANDBOX_WEBHOOK_SECRET</span>, <span className={s.mono}>ZYRO_BILLING_INGEST_SECRET</span> (32+ random characters). Never prefix them with NEXT_PUBLIC_.</p>
    </Card>
    <Card title="Gateway availability"><InlineForm intent="settings.save" hidden={{ section: "payments" }} confirmText="CONFIRM"><SettingFields fields={sectionById("payments")!.fields} values={values}/></InlineForm></Card>
  </>;
}

async function HealthTab({ client }: { client: Awaited<ReturnType<typeof requireOwner>>["client"] }) {
  const { result: health, ms: latency } = await timedRead<Health>("platform_system_health");
  const auth = await client.auth.getUser();
  const st = safepayStatus(); const h = health.data;
  const row = (label: string, ok: boolean | null, detail: string) => <li className={s.listItem}><span className={s.cellMain}><strong style={{ fontWeight: 500 }}>{label}</strong><span>{detail}</span></span>
    {ok === null ? <Badge tone="gray" label="Not configured"/> : ok ? <Badge tone="green" label="Operational"/> : <Badge tone="red" label="Problem"/>}</li>;
  return <Card title="System health" description="Live checks run for this request — nothing here is decorative." flush>
    <ul className={s.list}>
      {row("Application", true, `ZYRO POS SaaS v${process.env.npm_package_version ?? "0.1.0"} · Next.js · ${process.env.NODE_ENV}`)}
      {row("Database", !health.error, health.error ? health.error : `PostgreSQL ${h?.database_version} · ${latency} ms round-trip · ${h?.migrations} Control Center functions`)}
      {row("Row-level security", h ? h.rls_disabled_tables.length === 0 : false, h ? (h.rls_disabled_tables.length ? `RLS disabled on: ${h.rls_disabled_tables.join(", ")}` : "Enabled on every public and private table") : "Unknown")}
      {row("Authentication", !auth.error, auth.error ? "Supabase Auth did not verify this session" : "Supabase Auth verified the owner session (AAL2)")}
      {row("Payment gateway", st.apiKey && st.secretKey ? true : null, st.apiKey && st.secretKey ? "Safepay sandbox credentials present" : "Safepay sandbox credentials not set")}
      {row("Webhooks", h?.last_gateway_event ? true : null, h?.last_gateway_event ? `Last event ${date(h.last_gateway_event, true)}` : "No gateway events received yet")}
      {row("Billing cycle (background job)", h?.last_billing_cycle ? true : null, h?.last_billing_cycle ? `Last run ${date(h.last_billing_cycle, true)} · run manually from Subscriptions or schedule platform_run_billing_cycle()` : "Never run — no scheduler is connected yet")}
      {row("Queue", null, "No job queue is used by ZYRO")}
      {row("Error monitoring", null, "No error-monitoring service is connected (server logs only)")}
      {row("Audit activity", h ? h.warnings_24h === 0 : null, h ? `${h.audit_events_24h} events in 24h · ${h.warnings_24h} warnings` : "Unknown")}
    </ul>
    <div style={{ padding: "12px 18px", borderTop: "1px solid var(--c-border)" }}><Link className={cx(s.btn, s.secondary, s.sm)} href="/platform-admin/audit-logs?category=security"><Activity size={14}/>Security events</Link></div>
  </Card>;
}

function DangerTab({ values }: { values: Record<string, unknown> }) {
  return <>
    <Callout tone="danger">Changes here affect every business immediately. Each change requires confirmation and is recorded as a warning in the audit log.</Callout>
    <Card title="Maintenance & registrations" description="Maintenance mode blocks selling and edits for all businesses (data stays readable). Disabling registrations stops new businesses from being created.">
      <InlineForm intent="settings.save" hidden={{ section: "operations" }} confirmText="CONFIRM" danger submitLabel="Apply changes">
        <SettingFields fields={sectionById("operations")!.fields} values={values}/>
        <Field label="Reason (audit log)"><input className={s.input} name="reason" maxLength={500}/></Field>
      </InlineForm></Card>
    <div className={s.grid2}>
      <Card title="Disable trial creation"><p className={s.muted} style={{ marginTop: 0 }}>Turn off “Enable free trials” on Trial Configuration. Existing trials continue.</p><Link className={cx(s.btn, s.dangerOutline, s.sm)} href="/platform-admin/trial-configuration">Open trial settings</Link></Card>
      <Card title="Disable payment gateway"><p className={s.muted} style={{ marginTop: 0 }}>Stops new Safepay sandbox checkouts. Recorded payments are unaffected.</p><Link className={cx(s.btn, s.dangerOutline, s.sm)} href="/platform-admin/settings?tab=payments">Open payment settings</Link></Card>
      <Card title="Revoke administrator sessions"><p className={s.muted} style={{ marginTop: 0 }}>Signs the platform owner out on every device (refresh tokens revoked). You will need your authenticator to sign in again.</p>
        <ActionDialog intent="admin.signout_all" title="Sign out everywhere?" danger submitLabel="Revoke all sessions" confirmText="SIGN OUT" redirectTemplate="/{next}"
          description="All owner sessions are revoked through Supabase Auth, including this one." trigger={{ label: "Revoke all sessions", variant: "danger", size: "sm", icon: <LogOut size={14}/> }}/></Card>
      <Card title="Database"><p className={s.muted} style={{ marginTop: 0 }}>Destructive database operations (resets, deletions) are intentionally not available from the Control Center.</p><Badge tone="gray" label="Not available" plain/></Card>
    </div>
  </>;
}
