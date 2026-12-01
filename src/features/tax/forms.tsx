"use client";
import { useActionState } from "react";
import { Landmark, ShieldCheck } from "lucide-react";
import { saveTaxAuthority, testTaxAuthorityConnection, type TaxActionState } from "./actions";

type Authority = "PRA" | "FBR";
type Integration = {
  environment: "sandbox" | "production";
  registration_number: string;
  pos_id: string;
  branch_id: string | null;
  connector_url: string;
  credentials_configured: boolean;
  connection_status: "connected" | "not_connected" | "configuration_required" | "connection_failed";
  last_tested_at: string | null;
  last_success_at: string | null;
  last_response_summary: string;
};
type TaxAmounts = {
  fbr_enabled: boolean;
  pra_enabled: boolean;
  cash_basis_points: number;
  card_basis_points: number;
  pra_basis_points: number;
  invoice_charge_minor: number;
};
type Branch = { id: string; name: string };

function asPercent(value: number) { return (value / 100).toFixed(2); }
function asMoney(value: number) { const amount = BigInt(value); return `${amount / 100n}.${String(amount % 100n).padStart(2, "0")}`; }
function statusLabel(integration: Integration, authority: Authority) {
  if (authority === "PRA") return "Configuration Required";
  if (integration.connection_status === "connected") return "Connected";
  if (integration.connection_status === "connection_failed") return "Connection Failed";
  if (integration.connection_status === "configuration_required" || !integration.credentials_configured) return "Configuration Required";
  return "Not Connected";
}

export function TaxAuthorityForm({ authority, integration, tax, branches }: {
  authority: Authority; integration: Integration; tax: TaxAmounts; branches: Branch[];
}) {
  const [saveState, saveAction, saving] = useActionState<TaxActionState, FormData>(saveTaxAuthority, {});
  const [testState, testAction, testing] = useActionState<TaxActionState, FormData>(testTaxAuthorityConnection, {});
  const pra = authority === "PRA";
  const enabled = pra ? tax.pra_enabled : tax.fbr_enabled;
  const label = pra ? "Punjab Revenue Authority" : "Federal Board of Revenue";
  const latestSuccess = integration.last_success_at
    ? new Date(integration.last_success_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" }) + " PKT"
    : "Never";

  return <section className="setup-card tax-authority-card">
    <header className="tax-authority-heading">
      <span className="tax-authority-icon">{pra ? <Landmark size={22} /> : <ShieldCheck size={22} />}</span>
      <div><span className="eyebrow">{authority} TAX</span><h2>{label}</h2></div>
      <span className={`tax-status ${statusLabel(integration, authority) === "Connected" ? "is-connected" : ""}`}>{statusLabel(integration, authority)}</span>
    </header>
    <p className="muted">{enabled ? `Enabled — ${pra ? "service" : "goods"} tax rules apply to future invoices.` : `${authority} tax is disabled and will not be charged on future invoices.`}</p>

    <form action={saveAction} className="form-stack tax-authority-form" onSubmit={event => {
      const data = new FormData(event.currentTarget);
      if (data.get("enabled") !== "on" && !window.confirm(`Disable ${authority} tax for future invoices? Existing invoices and refunds keep their saved tax snapshot.`)) event.preventDefault();
    }}>
      <input type="hidden" name="authority" value={authority} />
      {!pra ? <><input type="hidden" name="cashRate" value={asPercent(tax.cash_basis_points)} /><input type="hidden" name="cardRate" value={asPercent(tax.card_basis_points)} /></>
        : <><input type="hidden" name="praRate" value={asPercent(tax.pra_basis_points)} /><input type="hidden" name="invoiceCharge" value={asMoney(tax.invoice_charge_minor)} /></>}
      <label className="tax-switch-row"><span><strong>Enable {authority} tax</strong><small>Independent from {pra ? "FBR" : "PRA"} tax settings.</small></span><input type="checkbox" className="tax-switch" name="enabled" defaultChecked={enabled} aria-label={`Enable ${authority} tax`} /></label>
      <div className="tax-field-grid">
        <label>Environment<select name="environment" defaultValue={integration.environment}><option value="sandbox">Sandbox</option><option value="production">Production</option></select></label>
        {!pra ? <>
          <label>FBR GST on goods (%)<input name="praRate" type="number" min="0" max="100" step="0.01" defaultValue={asPercent(tax.pra_basis_points)} required /></label>
          <label>FBR POS service fee (PKR; 0 if inapplicable)<input name="invoiceCharge" inputMode="decimal" defaultValue={asMoney(tax.invoice_charge_minor)} required /></label>
        </> : <>
          <label>PRA PST cash rate for services (%)<input name="cashRate" type="number" min="0" max="100" step="0.01" defaultValue={asPercent(tax.cash_basis_points)} required /></label>
          <label>PRA PST card rate for services (%)<input name="cardRate" type="number" min="0" max="100" step="0.01" defaultValue={asPercent(tax.card_basis_points)} required /></label>
        </>}
        <label>Registration / NTN<input name="registration" maxLength={80} defaultValue={integration.registration_number} placeholder={pra ? "Registration number from your PRA certificate" : "NTN from your FBR registration"} /></label>
        <label>{pra ? "POS / Branch ID" : "FBR POS ID"}<input name="posId" maxLength={120} defaultValue={integration.pos_id} placeholder={pra ? "Assigned branch or terminal ID" : "Assigned FBR POS ID"} /></label>
        {pra && <>
          <label>Fiscal component branch<select name="branchId" defaultValue={integration.branch_id ?? ""}><option value="">All accessible branches</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <label>Approved eIMS component URL<input name="connectorUrl" type="url" maxLength={500} defaultValue={integration.connector_url} placeholder="https:// or local component URL" /></label>
        </>}
      </div>
      {pra ? <p className="small-note">PRA eIMS uses an approved fiscal component/adapter. This URL is stored but not probed; the app will not assume a generic REST API.</p> : <div className="tax-endpoint-note"><strong>FBR Digital Invoicing API</strong><code>https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata</code><small>FBR documentation routes Sandbox or Production using the token. Connection testing calls the read-only Provinces reference endpoint only.</small></div>}
      {!pra && <p className="small-note">Set the POS service fee to PKR 1 only for applicable Tier-1 FBR POS integration. Digital Invoicing configuration alone does not establish eligibility.</p>}
      <label>Bearer token / connector credential<input name="apiToken" type="password" autoComplete="new-password" maxLength={2048} placeholder={integration.credentials_configured ? "Saved securely — leave blank to keep it" : "Enter credential"} /></label>
      {integration.credentials_configured && <label className="checkbox"><input type="checkbox" name="clearToken" />Clear saved credential</label>}
      {saveState.error && <p role="alert" className="error">{saveState.error}</p>}
      {saveState.message && <p role="status" className="notice">{saveState.message}</p>}
      <button className="button" disabled={saving}>{saving ? "Saving..." : `Save ${authority} configuration`}</button>
    </form>

    <div className="tax-connection-block">
      <div><strong>Last successful connection</strong><span>{latestSuccess}</span></div>
      {integration.last_tested_at && <div><strong>Last test</strong><span>{new Date(integration.last_tested_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT</span></div>}
      {integration.last_response_summary && <p className="small-note">{integration.last_response_summary}</p>}
      <form action={testAction}><input type="hidden" name="authority" value={authority} /><button className="button secondary" disabled={testing}>{testing ? "Testing..." : `Test ${authority} connection`}</button></form>
      {testState.error && <p role="alert" className="error">{testState.error}</p>}
      {testState.message && <p role="status" className={testState.success ? "notice" : "small-note"}>{testState.message}</p>}
    </div>
  </section>;
}



