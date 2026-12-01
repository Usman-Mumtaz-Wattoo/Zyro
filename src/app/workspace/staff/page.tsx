import { UsersRound as SectionIcon } from "lucide-react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { StaffForm } from "@/features/staff/form";
import { InvitationForm } from "@/features/staff/invitation-form";
import { revokeInvitation } from "@/features/staff/actions";

export default async function StaffPage() {
  const { client, organizationId, role } = await requireWorkspace("staff.invite");
  if (role === "MANAGER") {
    const { data, error } = await client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name");
    if (error) throw new Error("Unable to load assigned branches");
    return <main className="workspace workspace-panel"><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Invite a cashier</h1></div></header><section className="setup-card"><p>Invite cashiers to your assigned branches. Owners manage manager roles and existing staff access.</p><InvitationForm branches={data ?? []} cashierOnly /></section></main>;
  }
  const [branches, members, invitations] = await Promise.all([
    client.from("branches").select("id,name,active").eq("organization_id", organizationId).order("name"),
    client.from("organization_memberships").select("user_id,role,active,created_at").eq("organization_id", organizationId).neq("role", "OWNER").order("created_at"),
    client.from("staff_invitations").select("id,email,role,branch_ids,expires_at,created_at").eq("organization_id", organizationId).is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(50),
  ]);
  if (branches.error || members.error || invitations.error) throw new Error("Unable to load team access");
  const ids = (members.data ?? []).map(m => m.user_id);
  const assignments = ids.length ? await client.from("branch_memberships").select("user_id,branch_id").eq("organization_id", organizationId).in("user_id", ids) : { data: [], error: null };
  if (assignments.error) throw new Error("Unable to load branch assignments");
  const activeBranches = (branches.data ?? []).filter(b => b.active);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Team access</h1><p className="muted">Invite teammates to their assigned branches, or manage confirmed accounts directly.</p></div></header>
    <div className="content-columns">
      <section className="setup-card"><h2>Staff members</h2><div className="table-wrap"><table><thead><tr><th>Account ID</th><th>Role</th><th>Branches</th><th>Status</th></tr></thead><tbody>
        {members.data?.map(m => <tr key={m.user_id}><td><code>{m.user_id}</code></td><td>{m.role}</td><td>{assignments.data?.filter(a => a.user_id === m.user_id).map(a => branches.data?.find(b => b.id === a.branch_id)?.name).filter(Boolean).join(", ") || "None"}</td><td>{m.active ? "Active" : "Inactive"}</td></tr>)}
      </tbody></table>{!members.data?.length && <p className="empty-state">No team members have been added.</p>}</div></section>
      <aside className="setup-card"><h2>Invite a teammate</h2><p className="muted">Create a private, single-use link for the chosen email. Share it with your teammate; the app does not email it automatically.</p><InvitationForm branches={activeBranches} /></aside>
    </div>
    <section className="setup-card"><h2>Pending invitations</h2>{invitations.data?.length ? <div className="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>Branches</th><th>Expires</th><th></th></tr></thead><tbody>
      {invitations.data.map(inv => <tr key={inv.id}><td>{inv.email}</td><td>{inv.role}</td><td>{inv.branch_ids.map((id: string) => branches.data?.find(b => b.id === id)?.name ?? "Unavailable").join(", ")}</td><td>{new Date(inv.expires_at).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" })}</td><td><form action={revokeInvitation}><input type="hidden" name="invitationId" value={inv.id} /><button className="button secondary" type="submit">Revoke</button></form></td></tr>)}
    </tbody></table></div> : <p className="empty-state">No pending invitations.</p>}</section>
    <section className="setup-card"><h2>Existing confirmed account</h2><p className="muted">Grant or update access for someone who already registered and confirmed their email.</p><StaffForm branches={activeBranches} /></section>
  </main>;
}

