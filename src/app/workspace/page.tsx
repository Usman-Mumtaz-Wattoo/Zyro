import Link from "next/link";
import { Suspense } from "react";
import { accessibleBranches } from "@/lib/branch";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { ArrowUpRight, Clock3, MapPin, PackagePlus, ShoppingBag, Store, Truck } from "lucide-react";

import { DashboardAnalytics } from "@/features/dashboard/dashboard-analytics";
import { readAnalytics } from "@/features/dashboard/read";
import { KpiPanel } from "@/features/dashboard/kpi-panel";
import styles from "./dashboard.module.css";

async function Analytics() {
  const { client, organizationId, role, user, can } = await requireWorkspace();
  const initial = await readAnalytics(client, organizationId, "today").catch(() => null);
  const canReadSales = can("sales.read");
  const scope = [organizationId, user.id, role].join("/");
  return <DashboardAnalytics key={scope} initial={initial} scope={scope} canSellReports={canReadSales} canCatalog={can("catalog.write") || canReadSales}/>;
}

export default async function Workspace() {
  const { client, organizationId, can } = await requireWorkspace();
  const [org, branches] = await Promise.all([
    client.from("organizations").select("name,currency").eq("id", organizationId).single(),
    accessibleBranches(client, organizationId),
  ]);
  const {data: organization, error: orgError} = org;
  if (orgError) throw new Error("Unable to load workspace");

  const shortcuts = [
    { allowed: can("pos.sell"), href: "/workspace/pos", icon: ShoppingBag, title: "Open POS terminal", detail: "Start a sale" },
    { allowed: can("catalog.write"), href: "/workspace/catalog/new", icon: PackagePlus, title: "Add a product", detail: "Update your catalog" },
    { allowed: can("inventory.write"), href: "/workspace/purchasing", icon: Truck, title: "Open purchasing", detail: "Receive stock" },
  ].filter(action => action.allowed);

  return (
    <main className={`workspace ${styles.dashboard}`}>
      <header className={styles.overview}>
        <div className={styles.intro}>
          <span className={styles.kicker}>ZYRO / Business overview</span>
          <h1>{organization.name}</h1>
          <div className={styles.context}><Clock3 size={15} /> Pakistan Standard Time <span>{organization.currency}</span></div>
        </div>
        <dl className={styles.metrics}>
          <div><dt><Store />Active branches</dt><dd>{branches.length}</dd></div>
        </dl>
      </header>

      <Suspense fallback={null}><KpiPanel client={client} organizationId={organizationId} /></Suspense>

      {shortcuts.length > 0 && <nav className={styles.shortcuts} aria-label="Quick actions">
        {shortcuts.map(({ href, icon: Icon, title, detail }) => (
          <Link key={href} href={href}>
            <span className={styles.tileIcon}><Icon size={22} /></span>
            <span><strong>{title}</strong><small>{detail}</small></span>
            <ArrowUpRight size={18} />
          </Link>
        ))}
      </nav>}

      <Suspense fallback={<p role="status">Loading analytics…</p>}><Analytics /></Suspense>
      <div className={styles.panels}>

        <section className={styles.panel}>
          <div className={styles.panelTitle}><h2>Your branches</h2><Store size={20} /></div>
          {branches.length ? <ul className={styles.branches}>{branches.map(branch => (
            <li key={branch.id}><span className={styles.tileIcon}><MapPin size={19} /></span><strong>{branch.name}</strong><small>Active</small></li>
          ))}</ul> : <div className={styles.empty}><Store /><p>No active branches are available.</p></div>}
        </section>
      </div>
    </main>
  );
}



