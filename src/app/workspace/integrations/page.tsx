import Link from "next/link";
import { Plug } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PageHeader } from "@/components/ui/page";

type Config = { authority: "PRA" | "FBR"; environment: string; registration_number: string; connection_status: string; credentials_configured: boolean; last_tested_at: string | null; last_success_at: string | null };
const STATUS: Record<string, string> = { connected: "Connected", not_connected: "Not connected", configuration_required: "Setup needed", connection_failed: "Connection failed" };
const NAMES = { FBR: "FBR (goods, Federal Board of Revenue)", PRA: "PRA (services, Punjab Revenue Authority)" } as const;
const NOT_AVAILABLE = [["Online payment gateways", "No payment provider is integrated; card sales are recorded as payments taken on your own terminal."], ["SMS / WhatsApp / email campaigns", "No messaging provider is configured."], ["Accounting export", "Download Excel, PDF or CSV from the Reports page."]] as const;

export default async function IntegrationsPage() {
  const { client, organizationId } = await requireWorkspace("tax.write");
  const { data, error } = await client.from("tax_authority_configurations")
    .select("authority,environment,registration_number,connection_status,credentials_configured,last_tested_at,last_success_at").eq("organization_id", organizationId);
  if (error) throw new Error("Unable to load integrations");
  const byAuthority = new Map((data as Config[]).map(c => [c.authority, c]));
  const when = (v: string | null) => v ? new Date(v).toLocaleString("en-PK", { timeZone: "Asia/Karachi" }) : "Never";
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Plug} title="Integrations" description="The status of external connections. Credentials are stored server-side and are never shown here." />
    <div className="table-wrap"><table><thead><tr><th>Integration</th><th>Status</th><th>Environment</th><th>Registration</th><th>Credentials</th><th>Last successful</th><th></th></tr></thead><tbody>
      {(["FBR", "PRA"] as const).map(a => { const c = byAuthority.get(a); return <tr key={a}>
        <td>{NAMES[a]}</td><td>{STATUS[c?.connection_status ?? "configuration_required"]}</td><td>{c?.environment ?? "-"}</td><td>{c?.registration_number || "-"}</td>
        <td>{c?.credentials_configured ? "Saved" : "Not saved"}</td><td>{when(c?.last_success_at ?? null)}</td>
        <td><Link href="/workspace/settings/tax-configuration">Configure</Link></td></tr>; })}
    </tbody></table></div>
    <section className="setup-card"><h2>Not available yet</h2><ul>{NOT_AVAILABLE.map(([n, d]) => <li key={n}><strong>{n}.</strong> {d}</li>)}</ul></section>
  </main>;
}
