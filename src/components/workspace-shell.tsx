"use client";
import { BrandLogo } from "@/components/brand-logo";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { useSidebarPreference } from "@/components/use-sidebar-preference";


import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  Clock,
  Building2,
  CreditCard,
  Landmark,
  Wallet,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Percent,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,

  Ticket,
  Sun,
  Truck,
  Users,
  X,
} from "lucide-react";
import { signOut } from "@/features/auth/actions";
import { can as canWith, type Permission } from "@/lib/permissions";

type Icon = typeof LayoutDashboard;
type NavItem = { label: string; href: string; icon: Icon; permission?: Permission | Permission[]; ownerOnly?: boolean };

function subscribeTheme(onChange: () => void) {
  window.addEventListener("pos-theme-change", onChange);
  return () => window.removeEventListener("pos-theme-change", onChange);
}

function getThemeSnapshot() {
  return document.documentElement.classList.contains("dark");
}

function getServerThemeSnapshot() {
  return false;
}

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  { label: "Overview", items: [
    { label: "Dashboard", href: "/workspace", icon: LayoutDashboard },
    { label: "Reports", href: "/workspace/reports", icon: BarChart3, permission: "reports.read" },
    { label: "Notifications", href: "/workspace/notifications", icon: Bell },
  ] },
  { label: "Sales & Customers", items: [
    { label: "POS Terminal", href: "/workspace/pos", icon: ShoppingBag, permission: "pos.sell" },
    { label: "Sales", href: "/workspace/sales", icon: Receipt, permission: "sales.read" },
    { label: "Customers", href: "/workspace/customers", icon: Users, permission: "sales.read" },
  ] },
  { label: "Inventory & Supply", items: [
    { label: "Product Catalog", href: "/workspace/catalog", icon: Package, permission: ["catalog.write", "pos.sell", "sales.read"] },
    { label: "Inventory Control", href: "/workspace/inventory", icon: Boxes, permission: ["inventory.write", "reports.read"] },
    { label: "Purchasing", href: "/workspace/purchasing/orders", icon: Truck, permission: "inventory.write" },
    { label: "Stock Transfers", href: "/workspace/transfers/orders", icon: ArrowLeftRight, permission: "inventory.write" },
  ] },
  { label: "Business Management", items: [
    { label: "Attendance", href: "/workspace/attendance", icon: Clock },
    { label: "Register Sessions", href: "/workspace/registers", icon: Landmark, permission: ["pos.sell", "reports.read"] },
    { label: "Finance & Expenses", href: "/workspace/finance", icon: Wallet, permission: ["finance.write", "reports.read"] },
  ] },
  { label: "Administration", items: [
    { label: "Branches", href: "/workspace/branches", icon: Building2, permission: "staff.write" },
    { label: "Team Access", href: "/workspace/staff", icon: ShieldCheck, permission: "staff.invite" },
    { label: "Activity & Audit Logs", href: "/workspace/audit", icon: ScrollText, permission: "audit.read" },
    { label: "Coupons & Promotions", href: "/workspace/marketing", icon: Ticket, permission: "settings.write" },
    { label: "Tax Configuration", href: "/workspace/settings/tax-configuration", icon: Percent, permission: "tax.write" },
    { label: "Billing", href: "/workspace/billing", icon: CreditCard, ownerOnly: true },
    { label: "Business Settings", href: "/workspace/settings", icon: Settings, permission: "settings.write" },
  ] },
];

const pageTitles: Array<[string, string]> = [
  ["/workspace/catalog/new", "Add product"],
  ["/workspace/catalog/categories", "Categories"],
  ["/workspace/catalog/categories/", "Rename category"],
  ["/workspace/catalog/labels", "Print barcode stickers"],
  ["/workspace/catalog/import", "Import Products"],
  ["/workspace/catalog/", "Product details"],
  ["/workspace/catalog", "Product Catalog"],
  ["/workspace/pos", "POS Terminal"],
  ["/workspace/sales/scan", "Scan invoice"],
  ["/workspace/sales/", "Invoice details"],
  ["/workspace/sales", "Sales"],
  ["/workspace/customers", "Customers"],
  ["/workspace/customers/khata", "Khata"],
  ["/workspace/purchasing", "Purchasing"],
  ["/workspace/transfers", "Stock Transfers"],
  ["/workspace/billing", "Billing"],
  ["/workspace/welcome", "Welcome"],
  ["/workspace/settings", "Business Settings"],
  ["/workspace/settings/tax-configuration", "Tax Configuration"],
  ["/workspace/staff", "Team Access"],
  ["/workspace/inventory", "Inventory Control"],
  ["/workspace/inventory/movements", "Stock Movements"],
  ["/workspace/inventory/reorder", "Reorder Suggestions"],
  ["/workspace/finance", "Finance & Expenses"],
  ["/workspace/reports", "Reports"],
  ["/workspace/notifications", "Notifications"],
  ["/workspace/branches", "Branches"],
  ["/workspace/attendance", "Attendance"],
  ["/workspace/integrations", "Integrations"],
  ["/workspace/marketing", "Coupons & Promotions"],
  ["/workspace/purchasing/orders", "Purchase Orders"],
  ["/workspace/transfers/orders", "Transfer Orders"],
  ["/workspace/customers/loyalty", "Loyalty & Segments"],
  ["/workspace/registers", "Register Sessions"],
  ["/workspace/suppliers", "Suppliers"],
  ["/workspace/audit", "Activity & Audit Logs"],
  ["/workspace", "Dashboard"],
];

function canSee(permissions: readonly string[], permission?: Permission | Permission[]) {
  if (!permission) return true;
  return canWith(permissions, permission);
}

function isActive(pathname: string, href: string) {
  if (href === "/workspace/purchasing/orders" && ["/workspace/purchasing", "/workspace/suppliers"].includes(pathname)) return true;
  if (href === "/workspace/transfers/orders" && pathname === "/workspace/transfers") return true;
  return href === "/workspace" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

function NavigationPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="workspace-nav-pending" role="status" aria-label="Loading page" /> : null;
}

export function WorkspaceShell({
  organizationName,
  userEmail,
  role,
  roleLabel,
  permissions,
  branchCount,
  gate = "open",
  children,
}: {
  organizationName: string;
  userEmail: string;
  role: string;
  roleLabel: string;
  permissions: string[];
  branchCount: number;
  gate?: "open" | "no_plan" | "inactive" | "unavailable";
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const refreshId = searchParams.get("refresh");
  const [freshPages, setFreshPages] = useState<Record<string, string>>({});
  const seenRefreshIds = useRef(new Set<string>());
  useEffect(() => {
    if (!refreshId || !/^[0-9a-f-]{32,36}$/.test(refreshId) || seenRefreshIds.current.has(refreshId)) return;
    seenRefreshIds.current.add(refreshId);
    const updatedUrl = `${pathname}?${search}`;
    setFreshPages(current => current[pathname] === updatedUrl ? current : { ...current, [pathname]: updatedUrl });
  }, [pathname, search, refreshId]);
  useEffect(() => {
    const latest = freshPages[pathname];
    if (!latest || refreshId) return;
    // An older table link or browser Back may still target the original URL.
    // Keep its filters and use the latest mutation's cache key for fresh data.
    const version = new URLSearchParams(latest.split("?")[1]).get("refresh");
    if (!version) return;
    if (!search) { router.replace(latest, { scroll: false }); return; }
    const params = new URLSearchParams(search);
    params.set("refresh", version);
    router.replace(`${pathname}?${params}`, { scroll: false });
  }, [pathname, search, refreshId, freshPages, router]);
  const [hoveredHref, setHoveredHref] = useState("");
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  function cancelPrefetch() {
    clearTimeout(hoverTimer.current);
    setHoveredHref("");
  }
  function prefetchOnHover(event: React.PointerEvent, href: string) {
    if (event.pointerType !== "mouse" || gate !== "open" || href === pathname) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHoveredHref(href), 180);
  }
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarPreference("zyro_workspace_collapsed");
  const onPos = pathname === "/workspace/pos";
  const [posNavigationOpen, setPosNavigationOpen] = useState(false);
  const posFocus = onPos && !posNavigationOpen;
  const compactSidebar = !onPos && role === "OWNER" && sidebarCollapsed;
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({ "Business Management": true, Administration: true });
  const dark = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const title = pageTitles.find(([path]) => path.endsWith("/") ? pathname.startsWith(path) : path === pathname)?.[1] ?? "Workspace";
  const activeHref = navGroups.flatMap(group => group.items)
    .filter(item => (!item.ownerOnly || role === "OWNER") && canSee(permissions, item.permission))
    .reduce((best, item) => isActive(pathname, item.href) && item.href.length > best.length ? item.href : best, "");
  const initials = userEmail.split("@")[0]?.slice(0, 2).toUpperCase() || "U";

  function toggleTheme() {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.classList.toggle("light", !next);
    try { localStorage.setItem("pos_theme", next ? "dark" : "light"); } catch { /* storage may be unavailable */ }
    window.dispatchEvent(new Event("pos-theme-change"));
  }

  return (
    <div className="app-shell" data-sidebar-collapsed={compactSidebar || undefined} data-pos-focus={posFocus || undefined}>
      <aside id="workspace-sidebar" className={`app-sidebar${menuOpen ? " is-open" : ""}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <BrandLogo compact />
          <span className="brand-copy"><strong>{organizationName}</strong><small>ZYRO workspace</small></span>
          {(role === "OWNER" || onPos) && <SidebarToggle className="workspace-sidebar-toggle"
            expanded={!compactSidebar} controls="workspace-sidebar"
            onClick={() => onPos ? setPosNavigationOpen(false) : setSidebarCollapsed(!sidebarCollapsed)} />}
          <button className="mobile-close" type="button" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><X size={18} /></button>
        </div>
        <nav className="sidebar-nav">
          {navGroups.map((group) => {
            const items = group.items.filter((item) => (!item.ownerOnly || role === "OWNER") && canSee(permissions, item.permission));
            if (!items.length) return null;
            const holdsActive = items.some(item => item.href === activeHref);
            const open = holdsActive || !collapsed[group.label];
            const listId = `nav-${group.label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
            return <section className="nav-group" key={group.label}>
              <h2><button className="nav-group-toggle" type="button" aria-expanded={open} aria-controls={listId} disabled={holdsActive}
                onClick={() => setCollapsed((current) => ({ ...current, [group.label]: open }))}>
                {group.label}<ChevronDown size={13} aria-hidden="true" />
              </button></h2>
              <div id={listId} className="nav-group-items" data-closed={!open || undefined}>
              {items.map((item) => {
                const IconComponent = item.icon;
                const active = item.href === activeHref;
                return <Link className={`nav-item${active ? " active" : ""}`} href={freshPages[item.href] ?? item.href} key={item.href} aria-current={active ? "page" : undefined}
                  aria-label={item.label} title={compactSidebar ? item.label : undefined}
                  prefetch={hoveredHref === item.href}
                  onPointerEnter={event => prefetchOnHover(event, item.href)} onPointerLeave={cancelPrefetch}
                  onClick={() => { cancelPrefetch(); setMenuOpen(false); }}>
                  <IconComponent size={17} strokeWidth={1.9} aria-hidden="true" /><span>{item.label}</span>
                  {item.href === "/workspace/pos" && <span className="nav-badge">Cashier</span>}<NavigationPending />
                </Link>;
              })}
              </div>
            </section>;
          })}
        </nav>
        <div className="sidebar-footer">
          <div className="user-card">
            <span className="user-avatar">{initials}</span>
            <span className="user-copy"><strong>{userEmail.split("@")[0] || "User"}</strong><small>{userEmail}</small></span>
            <form action={signOut}><button className="sign-out" type="submit" aria-label="Sign out" title="Sign out"><LogOut size={16} /></button></form>
          </div>
        </div>
      </aside>

      {menuOpen && <button className="sidebar-backdrop" type="button" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}

      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-leading">
            <button className="mobile-menu" type="button" aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="workspace-sidebar" onClick={() => setMenuOpen(true)}><Menu size={19} /></button>
            {posFocus && <SidebarToggle className="workspace-sidebar-toggle" expanded={false} controls="workspace-sidebar" onClick={() => setPosNavigationOpen(true)} />}
            <div className="topbar-title"><span>WORKSPACE</span><strong>{title}</strong></div>
          </div>
          <div className="topbar-actions">
            <span className="context-pill"><span>Business</span><strong>{organizationName}</strong></span>
            <span className="context-pill branch-pill"><span>Locations</span><strong>{branchCount} active {branchCount === 1 ? "branch" : "branches"}</strong></span>
            <span className={`role-pill role-${role.toLowerCase()}`}>{roleLabel}</span>
            {gate === "open" && canWith(permissions, "pos.sell") && pathname !== "/workspace/pos" && <Link className="button quick-sale" href={freshPages["/workspace/pos"] ?? "/workspace/pos"}><ShoppingBag size={15} /> Quick sale</Link>}
            <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Switch to light mode" : "Switch to dark mode"}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>
        <div className="app-content">{gate !== "open" && !["/workspace/billing", "/workspace/welcome", "/workspace/sales"].some(path => pathname === path || pathname.startsWith(`${path}/`))
          ? <main className="workspace workspace-panel"><section className="setup-card" role="status">
              <h1>{gate === "unavailable" ? "Subscription status is unavailable" : gate === "no_plan" ? "Choose a plan to start using ZYRO" : "Your subscription is not active"}</h1>
              <p className="muted">{gate === "unavailable" ? "Refresh the page to try again. Your sales history stays available." : role === "OWNER" ? (gate === "no_plan" ? "This business has no plan yet. Start your free trial or subscribe to unlock the workspace." : "Subscribe or renew to unlock the workspace. Your sales history stays available.") : "Ask the business owner to activate the subscription. Your sales history stays available."}</p>
              {role === "OWNER" && <Link className="button" href="/workspace/billing">Go to Billing</Link>}
            </section></main>
          : children}</div>
      </div>
    </div>
  );
}
