import { UsersRound as SectionIcon } from "lucide-react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { StaffForm } from "@/features/staff/form";
import { InvitationForm } from "@/features/staff/invitation-form";
import { getInvitationEmailConfig } from "@/features/staff/invitation-email";
import { revokeInvitation } from "@/features/staff/actions";
import { MemberActiveForm, MemberRoleForm, RoleActiveForm, RoleEditor, type CatalogPermission, type RoleChoice } from "@/features/staff/team-forms";

type TeamMember = { user_id: string; email: string; role_key: string; custom_role_id: string | null; role_label: string; active: boolean; is_owner: boolean; branches: string[] };
type CustomRole = { id: string; name: string; description: string; active: boolean; permissions: string[]; member_count: number };
type RoleCatalog = { permissions: CatalogPermission[]; system_roles: { key: string; label: string; assignable: boolean }[]; custom_roles: CustomRole[] };

export default async function StaffPage() {
  const { client, organizationId, role } = await requireWorkspace("staff.invite");
  if (role === "MANAGER") {
    const { data, error } = await client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name");
    if (error) throw new Error("Unable to load assigned branches");
    return <main className="workspace workspace-panel"><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Invite a cashier</h1></div></header><section className="setup-card"><p>Invite cashiers to your assigned branches. Owners manage manager roles and existing staff access.</p><InvitationForm branches={data ?? []} cashierOnly /></section></main>;
  }
  const [branches, team, rolesResult, invitations] = await Promise.all([
    client.from("branches").select("id,name,active").eq("organization_id", organizationId).order("name"),
    client.rpc("team_members", { p_organization_id: organizationId }),
    client.rpc("list_roles", { p_organization_id: organizationId }),
    client.from("staff_invitations").select("id,email,role,branch_ids,expires_at,created_at").eq("organization_id", organizationId).is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(50),
  ]);
  if (branches.error || team.error || rolesResult.error || invitations.error) throw new Error("Unable to load team access");
  const members = ((team.data ?? []) as TeamMember[]).filter(m => !m.is_owner);
  const catalog = rolesResult.data as RoleCatalog;
  const choices: RoleChoice[] = [
    ...catalog.system_roles.filter(r => r.assignable).map(r => ({ value: `builtin:${r.key}`, label: r.label })),
    ...catalog.custom_roles.filter(r => r.active).map(r => ({ value: `custom:${r.id}`, label: `${r.name} (custom)` })),
  ];
  const currentChoice = (m: TeamMember) => m.custom_role_id ? `custom:${m.custom_role_id}` : `builtin:${m.role_key}`;
  const activeBranches = (branches.data ?? []).filter(b => b.active);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Team access</h1><p className="muted">Invite teammates to their assigned branches, or manage confirmed accounts directly.</p></div></header>
    <div className="content-columns">
      <section className="setup-card"><h2>Staff members</h2><div className="table-wrap"><table><thead><tr><th>Member</th><th>Role</th><th>Branches</th><th>Status</th><th>Access</th></tr></thead><tbody>
        {members.map(m => <tr key={m.user_id}><td>{m.email}</td><td>{m.active ? <MemberRoleForm userId={m.user_id} current={currentChoice(m)} choices={choices} /> : m.role_label}</td><td>{m.branches.join(", ") || "None"}</td><td>{m.active ? "Active" : "Inactive"}</td><td><MemberActiveForm userId={m.user_id} active={m.active} /></td></tr>)}
      </tbody></table>{!members.length && <p className="empty-state">No team members have been added.</p>}</div></section>
      <aside className="setup-card"><h2>Invite a teammate</h2><p className="muted">Enter the recipient email and choose their role and branches. Send an email invitation for your teammate to accept and set up their account.</p><InvitationForm branches={activeBranches} automaticEmail={Boolean(getInvitationEmailConfig())} /></aside>
    </div>
    <section className="setup-card"><h2>Pending invitations</h2>{invitations.data?.length ? <div className="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>Branches</th><th>Expires</th><th></th></tr></thead><tbody>
      {invitations.data.map(inv => <tr key={inv.id}><td>{inv.email}</td><td>{inv.role}</td><td>{inv.branch_ids.map((id: string) => branches.data?.find(b => b.id === id)?.name ?? "Unavailable").join(", ")}</td><td>{new Date(inv.expires_at).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" })}</td><td><form action={revokeInvitation}><input type="hidden" name="invitationId" value={inv.id} /><button className="button secondary" type="submit">Revoke</button></form></td></tr>)}
    </tbody></table></div> : <p className="empty-state">No pending invitations.</p>}</section>
    <section className="setup-card"><h2>Custom roles</h2><p className="muted">Built-in roles keep their current access. Create a custom role to give a teammate exactly the permissions they need. Assign it from the Role column above. Owner-only actions can never be delegated.</p>
      {catalog.custom_roles.length ? <div className="table-wrap"><table><thead><tr><th>Role</th><th>Permissions</th><th>Members</th><th>Status</th><th></th></tr></thead><tbody>
        {catalog.custom_roles.map(r => <tr key={r.id}><td><strong>{r.name}</strong><br /><small className="muted">{r.description}</small></td><td>{r.permissions.map(k => catalog.permissions.find(p => p.key === k)?.label ?? k).join(", ") || "None"}</td><td>{r.member_count}</td><td>{r.active ? "Active" : "Inactive"}</td><td><RoleActiveForm roleId={r.id} active={r.active} /></td></tr>)}
      </tbody></table></div> : <p className="empty-state">No custom roles yet.</p>}
      <h3>Create a role</h3><RoleEditor catalog={catalog.permissions} />
      {catalog.custom_roles.map(r => <details key={r.id}><summary>Edit {r.name}</summary><RoleEditor catalog={catalog.permissions} role={r} /></details>)}
    </section>
    <section className="setup-card"><h2>Existing confirmed account</h2><p className="muted">Grant or update access for someone who already registered and confirmed their email.</p><StaffForm branches={activeBranches} /></section>
  </main>;
}
