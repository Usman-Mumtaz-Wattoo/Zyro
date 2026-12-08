import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PageHeader } from "@/components/ui/page";
import { createBranch, setMemberBranches, updateBranch } from "@/features/branches/management-actions";

type Branch = { id: string; name: string; address: string | null; phone: string | null; active: boolean; staff_count: number; open_registers: number };
type Member = { user_id: string; email: string; is_owner: boolean; active: boolean; role_label: string; branch_ids: string[] };

export default async function BranchesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("staff.write");
  const f = singleValueParams(await searchParams);
  const { data, error } = await client.rpc("branch_overview", { p_organization_id: organizationId });
  if (error) throw new Error("Unable to load branches");
  const { branches, members } = data as { branches: Branch[]; members: Member[] };
  const active = branches.filter(b => b.active);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Building2} title="Branches" description="Your locations, and which team members can work in each." />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <section className="setup-card"><h2>Add a branch</h2>
      <form action={createBranch} className="search-bar">
        <label>Name<input name="name" required minLength={2} maxLength={120} /></label><label>Address<input name="address" maxLength={300} /></label><label>Phone<input name="phone" maxLength={40} /></label>
        <button className="button">Add branch</button></form></section>
    <div className="table-wrap"><table><thead><tr><th>Branch</th><th>Phone</th><th>Team</th><th>Open registers</th><th>Status</th></tr></thead><tbody>
      {branches.map(b => <tr key={b.id}>
        <td><details><summary>{b.name}{b.address && <small className="muted"> · {b.address}</small>}</summary>
          <form action={updateBranch} className="search-bar"><input type="hidden" name="branchId" value={b.id} />
            <label>Name<input name="name" required minLength={2} maxLength={120} defaultValue={b.name} /></label>
            <label>Address<input name="address" maxLength={300} defaultValue={b.address ?? ""} /></label>
            <label>Phone<input name="phone" maxLength={40} defaultValue={b.phone ?? ""} /></label>
            <label>Status<select name="active" defaultValue={String(b.active)}><option value="true">Active</option><option value="false">Inactive</option></select></label>
            <button className="button">Save</button></form></details></td>
        <td>{b.phone ?? "-"}</td><td>{b.staff_count}</td><td>{b.open_registers}</td><td>{b.active ? "Active" : "Inactive"}</td></tr>)}
    </tbody></table></div>
    <section className="setup-card"><h2>Team branch access</h2>
      <p className="muted">The owner can always access every branch. Everyone else works only in the branches ticked here.</p>
      <div className="table-wrap"><table><thead><tr><th>Member</th><th>Role</th><th>Branches</th></tr></thead><tbody>
        {members.map(m => <tr key={m.user_id}><td>{m.email}{!m.active && <small className="muted"> (inactive)</small>}</td><td>{m.role_label}</td>
          <td>{m.is_owner ? "All branches" : <form action={setMemberBranches} className="branch-picker"><input type="hidden" name="userId" value={m.user_id} />
            {active.map(b => <label key={b.id} className="checkbox"><input type="checkbox" name="branchIds" value={b.id} defaultChecked={m.branch_ids.includes(b.id)} /> {b.name}</label>)}
            <button className="button secondary">Save access</button></form>}</td></tr>)}
      </tbody></table></div></section>
  </main>;
}
