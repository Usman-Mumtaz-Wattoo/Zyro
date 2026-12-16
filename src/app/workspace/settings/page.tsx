import { Store as SectionIcon } from "lucide-react";
import Link from "next/link";
import { ChevronRight, Percent } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { ReceiptSettingsForm } from "@/features/settings/receipt-settings-form";

export default async function Settings() {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const { data: settings, error } = await client.from("store_receipt_settings").select("logo_url,receipt_header,receipt_footer,ntn,strn")
    .eq("organization_id", organizationId).maybeSingle();
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">WORKSPACE</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Business settings</h1>
    <p className="muted">Set the branding and tax details that appear on receipts.</p></div></header>
    <div className="content-columns">
      <section className="setup-card">
        <h2>Receipt details</h2>
        {error ? <p role="alert">Receipt settings are temporarily unavailable.</p> : <ReceiptSettingsForm settings={settings ?? {}} />}
      </section>
      <Link className="setup-card settings-tax-link" href="/workspace/settings/tax-configuration">
        <span className="tileIcon"><Percent size={21} /></span><span><h2>Tax Configuration</h2><p className="muted">Configure separate PRA and FBR rates, status, and connection settings.</p></span><ChevronRight size={19} />
      </Link>
    </div>
  </main>;
}
