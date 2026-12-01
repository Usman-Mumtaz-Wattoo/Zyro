import { Landmark as SectionIcon } from "lucide-react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { TaxAuthorityForm } from "@/features/tax/forms";

export default async function TaxConfigurationPage() {
  const { client, organizationId } = await requireWorkspace("tax.write");
  const [taxResult, integrationsResult, branchesResult] = await Promise.all([
    client.from("tax_configurations").select("fbr_enabled,pra_enabled,cash_basis_points,card_basis_points,pra_basis_points,invoice_charge_minor")
      .eq("organization_id", organizationId).single(),
    client.from("tax_authority_configurations").select("authority,environment,registration_number,pos_id,branch_id,connector_url,credentials_configured,connection_status,last_tested_at,last_success_at,last_response_summary")
      .eq("organization_id", organizationId),
    client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name"),
  ]);
  if (taxResult.error || integrationsResult.error || branchesResult.error) throw new Error("Unable to load tax configuration");

  const integrations = integrationsResult.data ?? [];
  const pra = integrations.find(integration => integration.authority === "PRA");
  const fbr = integrations.find(integration => integration.authority === "FBR");
  if (!pra || !fbr) throw new Error("Tax authority configuration is not initialized for this business");

  return <main className="workspace workspace-panel tax-configuration-page">
    <Link className="eyebrow" href="/workspace/settings">BUSINESS SETTINGS</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Tax Configuration</h1><p className="muted">Configure independent PRA and FBR tax rules for this business.</p></div></header>
    <p className="tax-configuration-notice">Tax calculations use your configured assumptions. Confirm applicable rates with your tax adviser. Government invoice submission requires an approved integration adapter and is not enabled by these settings.</p>
    <div className="tax-authority-grid">
      <TaxAuthorityForm authority="PRA" integration={pra} tax={taxResult.data} branches={branchesResult.data ?? []} />
      <TaxAuthorityForm authority="FBR" integration={fbr} tax={taxResult.data} branches={branchesResult.data ?? []} />
    </div>
    <section className="setup-card tax-classification-help"><h2>Product tax classification</h2><p>Choose <strong>Goods</strong> for FBR-taxable items, <strong>Services</strong> for PRA-taxable items, or <strong>Tax exempt</strong>. Checkout applies only the enabled authority to matching products.</p><Link className="button secondary" href="/workspace/catalog">Review product classifications</Link></section>
  </main>;
}
