"use client";
import { BrandLogo } from "@/components/brand-logo";


import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Percent,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,

  Tags,
  Sun,
  Truck,
  Users,
  X,
} from "lucide-react";
import { signOut } from "@/features/auth/actions";
import { hasPermission, type Permission } from "@/lib/permissions";

type Icon = typeof LayoutDashboard;
type NavItem = { label: string; href: string; icon: Icon; permission?: Permission | Permission[] };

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
  { label: "Operations", items: [
    { label: "Dashboard", href: "/workspace", icon: LayoutDashboard },
    { label: "POS terminal", href: "/workspace/pos", icon: ShoppingBag, permission: "pos.sell" },
    { label: "Sales orders", href: "/workspace/sales", icon: Receipt, permission: "sales.read" },
    { label: "Customers", href: "/workspace/customers", icon: Users, permission: "sales.read" },
  ] },
  { label: "Catalog & inventory", items: [
    { label: "Product catalog", href: "/workspace/catalog", icon: Package, permission: ["catalog.write", "pos.sell", "sales.read"] },
    { label: "Categories", href: "/workspace/catalog/categories", icon: Tags, permission: "catalog.write" },
    { label: "Purchasing", href: "/workspace/purchasing", icon: Truck, permission: "inventory.write" },
    { label: "Stock transfers", href: "/workspace/transfers", icon: ArrowLeftRight, permission: "inventory.write" },
  ] },
  { label: "Administration", items: [
    { label: "Business settings", href: "/workspace/settings", icon: Settings, permission: "settings.write" },
    { label: "Team access", href: "/workspace/staff", icon: ShieldCheck, permission: "staff.invite" },
    { label: "Tax Configuration", href: "/workspace/settings/tax-configuration", icon: Percent, permission: "tax.write" },
  ] },
];

const pageTitles: Array<[string, string]> = [
  ["/workspace/catalog/new", "Add product"],
  ["/workspace/catalog/categories", "Categories"],
  ["/workspace/catalog/categories/", "Rename category"],
  ["/workspace/catalog/", "Product details"],
  ["/workspace/catalog", "Product catalog"],
  ["/workspace/pos", "POS terminal"],
  ["/workspace/sales/", "Invoice details"],
  ["/workspace/sales", "Sales orders"],
  ["/workspace/customers", "Customers"],
  ["/workspace/purchasing", "Purchasing"],
  ["/workspace/transfers", "Stock transfers"],
  ["/workspace/settings", "Business settings"],
  ["/workspace/settings/tax-configuration", "Tax Configuration"],
  ["/workspace/staff", "Team access"],
  ["/workspace", "Dashboard"],
];

function canSee(role: string, permission?: Permission | Permission[]) {
  if (!permission) return true;
  return Array.isArray(permission)
    ? permission.some((item) => hasPermission(role, item))
    : hasPermission(role, permission);
}

function isActive(pathname: string, href: string) {
  return href === "/workspace" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function WorkspaceShell({
  organizationName,
  userEmail,
  role,
  branchCount,
  children,
}: {
  organizationName: string;
  userEmail: string;
  role: string;
  branchCount: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const dark = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const title = pageTitles.find(([path]) => path.endsWith("/") ? pathname.startsWith(path) : path === pathname)?.[1] ?? "Workspace";
  const initials = userEmail.split("@")[0]?.slice(0, 2).toUpperCase() || "U";

  function toggleTheme() {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.classList.toggle("light", !next);
    try { localStorage.setItem("pos_theme", next ? "dark" : "light"); } catch { /* storage may be unavailable */ }
    window.dispatchEvent(new Event("pos-theme-change"));
  }

  return (
    <div className="app-shell">
      <aside className={`app-sidebar${menuOpen ? " is-open" : ""}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <BrandLogo compact />
          <span className="brand-copy"><strong>{organizationName}</strong><small>ZYRO workspace</small></span>
          <button className="mobile-close" type="button" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><X size={18} /></button>
        </div>
        <nav className="sidebar-nav">
          {navGroups.map((group) => {
            const items = group.items.filter((item) => canSee(role, item.permission));
            if (!items.length) return null;
            return <section className="nav-group" key={group.label}>
              <h2>{group.label}</h2>
              {items.map((item) => {
                const IconComponent = item.icon;
                const active = item.href === "/workspace/catalog" && pathname.startsWith("/workspace/catalog/categories") ? false : isActive(pathname, item.href);
                return <Link className={`nav-item${active ? " active" : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}>
                  <IconComponent size={17} strokeWidth={1.9} /><span>{item.label}</span>
                  {item.href === "/workspace/pos" && <span className="nav-badge">Cashier</span>}
                </Link>;
              })}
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
            <button className="mobile-menu" type="button" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={19} /></button>
            <div className="topbar-title"><span>WORKSPACE</span><strong>{title}</strong></div>
          </div>
          <div className="topbar-actions">
            <span className="context-pill"><span>Business</span><strong>{organizationName}</strong></span>
            <span className="context-pill branch-pill"><span>Locations</span><strong>{branchCount} active {branchCount === 1 ? "branch" : "branches"}</strong></span>
            <span className={`role-pill role-${role.toLowerCase()}`}>{role.replace(/_/g, " ")}</span>
            {hasPermission(role, "pos.sell") && pathname !== "/workspace/pos" && <Link className="button quick-sale" href="/workspace/pos"><ShoppingBag size={15} /> Quick sale</Link>}
            <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Switch to light mode" : "Switch to dark mode"}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>
        <div className="app-content">{children}</div>
      </div>
    </div>
  );
}

