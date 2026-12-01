import Link from "next/link";
import { Bell } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PageHeader } from "@/components/ui/page";

type Alert = { kind: string; severity: "high" | "medium" | "low"; title: string; detail: string; href: string };
const RANK = { high: 0, medium: 1, low: 2 } as const;
const LABEL = { high: "Needs attention", medium: "Worth a look", low: "Housekeeping" } as const;

export default async function NotificationsPage() {
  const { client, organizationId } = await requireWorkspace();
  const { data, error } = await client.rpc("business_alerts", { p_organization_id: organizationId });
  if (error) throw new Error("Unable to load notifications");
  const alerts = [...(data as Alert[])].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Bell} title="Notifications" description="What needs your attention right now, based on live data for the branches you can access." />
    {alerts.length ? <div className="table-wrap"><table><thead><tr><th>Priority</th><th>Alert</th><th>Details</th><th></th></tr></thead><tbody>
      {alerts.map(a => <tr key={a.kind}><td>{LABEL[a.severity]}</td><td>{a.title}</td><td>{a.detail}</td><td><Link href={a.href}>Open</Link></td></tr>)}
    </tbody></table></div> : <p className="empty-state">Nothing needs your attention right now.</p>}
  </main>;
}
