import { Store as SectionIcon } from "lucide-react";
import Link from "next/link";
import { ChevronRight, Percent } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { BranchForm, BranchStatusForm } from "@/features/settings/forms";

export default async function Settings() {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const { data: branches, error } = await client.from("branches").select("id,name,active,created_at")
    .eq("organization_id", organizationId).order("name");
  if (error) throw new Error("Unable to load business settings");
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">WORKSPACE</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Business settings</h1>
    <p className="muted">Manage business locations and tax integrations.</p></div></header>
    <div className="content-columns">
      <Link className="setup-card" href="/workspace/settings/subscription"><h2>Billing &amp; subscription</h2><p>Review your plan, usage, available plans and subscription history.</p></Link>
      <section className="setup-card">
        <h2>Branches</h2>
        <div className="table-wrap"><table><thead><tr><th>Branch</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {branches?.map(branch => <tr key={branch.id}><td>{branch.name}</td><td>{branch.active ? "Active" : "Archived"}</td><td><BranchStatusForm id={branch.id} active={branch.active} /></td></tr>)}
        </tbody></table>{!branches?.length && <p className="empty-state">No branches yet.</p>}</div>
        <BranchForm />
      </section>
      <Link className="setup-card settings-tax-link" href="/workspace/settings/tax-configuration">
        <span className="tileIcon"><Percent size={21} /></span><span><h2>Tax Configuration</h2><p className="muted">Configure separate PRA and FBR rates, status, and connection settings.</p></span><ChevronRight size={19} />
      </Link>
    </div>
  </main>;
}
