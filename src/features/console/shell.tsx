"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Activity, Bell, Building2, ChartNoAxesCombined, ChevronRight, CreditCard, FileText, FlaskConical, KeyRound, LayoutDashboard, Layers,
  LogOut, Menu, Moon, Search, Settings, ShieldCheck, Sun, Tags, Timer, UserRound, Users, X,
} from "lucide-react";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { useSidebarPreference } from "@/components/use-sidebar-preference";
import s from "./console.module.css";
import { ToastProvider } from "./client";
import { consoleSignOut } from "./actions";
import { relative } from "./format";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const NAV = [
  { group: "OVERVIEW", items: [{ href: "/platform-admin", label: "Overview", icon: LayoutDashboard }] },
  { group: "PLATFORM MANAGEMENT", items: [{ href: "/platform-admin/businesses", label: "Businesses", icon: Building2 }, { href: "/platform-admin/users", label: "Users", icon: Users }] },
  { group: "BILLING & SUBSCRIPTIONS", items: [
    { href: "/platform-admin/subscriptions", label: "Subscriptions", icon: Layers },
    { href: "/platform-admin/trial-configuration", label: "Trial Configuration", icon: Timer },
    { href: "/platform-admin/plans-and-pricing", label: "Plans & Pricing", icon: Tags },
    { href: "/platform-admin/payments", label: "Payments", icon: CreditCard },
    { href: "/platform-admin/invoices", label: "Invoices", icon: FileText },
  ] },
  { group: "INSIGHTS", items: [{ href: "/platform-admin/revenue-analytics", label: "Revenue Analytics", icon: ChartNoAxesCombined }] },
  { group: "SYSTEM", items: [{ href: "/platform-admin/settings", label: "Settings", icon: Settings }, { href: "/platform-admin/audit-logs", label: "Audit Logs", icon: Activity }] },
];
const LABELS: Record<string, string> = Object.fromEntries(NAV.flatMap(g => g.items).map(i => [i.href.split("/").pop()!, i.label]));
LABELS.print = "Print";

function useTheme(): ["light" | "dark", (t: "light" | "dark") => void] {
  const dark = useSyncExternalStore(cb => { window.addEventListener("pos-theme-change", cb); return () => window.removeEventListener("pos-theme-change", cb); },
    () => document.documentElement.classList.contains("dark"), () => false);
  const set = useCallback((t: "light" | "dark") => {
    document.documentElement.classList.toggle("dark", t === "dark"); document.documentElement.classList.toggle("light", t === "light");
    try { localStorage.setItem("pos_theme", t); } catch { /* ignore */ }
    window.dispatchEvent(new Event("pos-theme-change"));
  }, []);
  return [dark ? "dark" : "light", set];
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open, close]);
  return ref;
}

export function ConsoleShell({ email, userId, sandbox, children }: { email: string; userId: string; sandbox: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarPreference("zyro_console_collapsed");
  const [drawer, setDrawer] = useState(false);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const closeDrawer = useCallback(() => {
    setDrawer(false);
    drawerTrigger.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);
  const isActive = (href: string) => href === "/platform-admin" ? pathname === href : pathname === href || pathname.startsWith(href + "/");
  const segments = pathname.split("/").filter(Boolean).slice(1);
  return <ToastProvider><div className={cx(s.root, sidebarCollapsed && s.sidebarCollapsed, drawer && s.drawerOpen)}>
    <aside id="console-sidebar" className={s.sidebar} aria-label="Control Center navigation"
      onKeyDown={event => { if (drawer && event.key === "Escape") closeDrawer(); }}>
      <div className={s.sidebarHeader}>
        <Link href="/platform-admin" className={s.brand} onClick={() => setDrawer(false)} aria-label="ZYRO Control Center">
          <Image src="/brand/zyro-dark.svg" alt="ZYRO" width={101} height={30} className={s.brandLogo} priority/>
          <Image src="/brand/icon-192.png" alt="" width={36} height={36} className={s.compactLogo}/>
          <span className={s.brandTag}>OWNER</span>
        </Link>
        <SidebarToggle className={s.desktopOnly} expanded={!sidebarCollapsed} controls="console-sidebar"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)} />
        <button type="button" className={cx(s.mobileOnly, s.drawerClose)} aria-label="Close navigation" onClick={closeDrawer}><X size={18} aria-hidden="true" /></button>
      </div>
      <nav className={s.nav}>{NAV.map(group => <div key={group.group} className={s.navGroup}><div className={s.navLabel}>{group.group}</div>
        {group.items.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={cx(s.navItem, isActive(href) && s.navActive)} aria-current={isActive(href) ? "page" : undefined} aria-label={label} title={sidebarCollapsed ? label : undefined} onClick={() => setDrawer(false)}>
          <Icon size={17} aria-hidden="true"/><span>{label}</span></Link>)}</div>)}</nav>
      <div className={s.sidebarFoot}>{sandbox && <span className={s.envPill} title="Safepay sandbox"><FlaskConical size={14} aria-hidden="true"/><span>SAFEPAY SANDBOX</span></span>}<span className={s.sidebarStatus}>Owner access · MFA verified</span></div>
    </aside>
    <div className={s.backdrop} onClick={closeDrawer}/>
    <div className={s.main}>
      <header className={s.topbar}>
        <button ref={drawerTrigger} type="button" className={cx(s.btn, s.ghost, s.iconBtn, s.mobileOnly)} onClick={() => setDrawer(!drawer)} aria-label={drawer ? "Close navigation" : "Open navigation"} aria-expanded={drawer} aria-controls="console-sidebar"><Menu size={18} aria-hidden="true" /></button>
        <nav className={s.crumbs} aria-label="Breadcrumb">
          <Link href="/platform-admin">Control Center</Link>
          {segments.map((seg, i) => { const href = "/platform-admin/" + segments.slice(0, i + 1).join("/"); const last = i === segments.length - 1;
            const label = LABELS[seg] ?? (seg.length > 20 ? "Details" : seg);
            return <span key={href} className={s.row} style={{ gap: 6, flexWrap: "nowrap" }}><ChevronRight size={13} opacity={0.5}/>{last ? <strong>{label}</strong> : <Link href={href}>{label}</Link>}</span>; })}
        </nav>
        <span className={s.topSpacer}/>
        <button type="button" className={s.searchTrigger} onClick={() => setSearchOpen(true)} aria-label="Search the platform"><Search size={15}/><span>Search…</span><kbd className={s.kbd}>Ctrl K</kbd></button>
        <Notifications/>
        <ThemeToggle/>
        <ProfileMenu email={email} userId={userId}/>
      </header>
      <main className={s.content}>{children}</main>
    </div>
    {searchOpen && <SearchPalette onClose={() => setSearchOpen(false)}/>}
  </div></ToastProvider>;
}

type Hit = { type: string; id: string; title: string; subtitle: string; href: string };
const typeLabel: Record<string, string> = { business: "Businesses", user: "Users", subscription: "Subscriptions", invoice: "Invoices", payment: "Payments" };

function SearchPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [active, setActive] = useState(0);
  const timer = useRef<number | null>(null);
  const seq = useRef(0);
  const search = (value: string) => {
    setQuery(value); setActive(0);
    if (timer.current) window.clearTimeout(timer.current);
    if (value.trim().length < 2) { setHits([]); setState("idle"); return; }
    setState("loading");
    const mine = ++seq.current;
    timer.current = window.setTimeout(async () => {
      try {
        const r = await fetch(`/api/platform-admin/search?q=${encodeURIComponent(value.trim())}`, { cache: "no-store" });
        if (!r.ok) throw new Error();
        const data = await r.json() as { results: Hit[] };
        if (mine === seq.current) { setHits(data.results); setState("idle"); }
      } catch { if (mine === seq.current) setState("error"); }
    }, 220);
  };
  const go = (hit: Hit | undefined) => { if (hit) { onClose(); router.push(hit.href); } };
  const groups = Object.entries(hits.reduce<Record<string, Hit[]>>((acc, h) => { (acc[h.type] ??= []).push(h); return acc; }, {}));
  const flat = groups.flatMap(([, list]) => list);
  return <div className={s.overlay} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={s.palette} role="dialog" aria-modal="true" aria-label="Search">
      <div className={s.paletteInput}><Search size={17} className={s.muted}/>
        <input autoFocus value={query} placeholder="Search businesses, users, subscriptions, invoices, payments…" aria-label="Search"
          onChange={e => search(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, flat.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
            else if (e.key === "Enter") go(flat[active]);
          }}/>
        <kbd className={s.kbd}>Esc</kbd></div>
      <div className={s.paletteResults} role="listbox">
        {query.trim().length < 2 ? <p className={s.muted} style={{ padding: "14px 10px", margin: 0 }}>Type at least two characters. Search by name, email, ID, invoice number or transaction reference.</p>
          : state === "loading" && !hits.length ? <p className={s.muted} style={{ padding: "14px 10px", margin: 0 }}>Searching…</p>
          : state === "error" ? <p className={s.fieldError} style={{ padding: "14px 10px", margin: 0 }}>Search is unavailable right now.</p>
          : !hits.length ? <p className={s.muted} style={{ padding: "14px 10px", margin: 0 }}>No results for “{query}”.</p>
          : groups.map(([type, list]) => <div key={type}><div className={s.paletteGroup}>{typeLabel[type] ?? type}</div>
              {list.map(hit => { const idx = flat.indexOf(hit); return <div key={hit.type + hit.id} role="option" aria-selected={idx === active} className={s.paletteItem}
                onMouseEnter={() => setActive(idx)} onClick={() => go(hit)}><div><strong>{hit.title}</strong><small>{hit.subtitle}</small></div></div>; })}</div>)}
      </div>
    </div>
  </div>;
}

type Note = { key: string; type: string; title: string; body: string; href: string; at: string; tone: string; read: boolean };
function Notifications() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Note[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(0);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside(open, close);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/platform-admin/notifications", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const data = await r.json() as { items: Note[]; unread: number };
      setItems(data.items); setUnread(data.unread); setError(false); setNow(Date.now());
    } catch { setError(true); }
  }, []);
  useEffect(() => { const t = window.setTimeout(load, 0); const i = window.setInterval(load, 120000); return () => { window.clearTimeout(t); window.clearInterval(i); }; }, [load]);
  const mark = async (body: { keys?: string[]; all?: boolean }) => {
    await fetch("/api/platform-admin/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await load();
  };
  return <div className={s.menuWrap} ref={ref}>
    <button type="button" className={cx(s.btn, s.ghost, s.iconBtn)} aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} aria-expanded={open}
      onClick={() => { setOpen(v => !v); if (!open) void load(); }}><Bell size={18}/>{unread > 0 && <span className={s.countBadge}>{unread > 9 ? "9+" : unread}</span>}</button>
    {open && <div className={s.panel} role="dialog" aria-label="Notifications">
      <div className={s.panelHead}><strong>Notifications</strong>{unread > 0 && <button type="button" className={cx(s.btn, s.ghost, s.sm)} onClick={() => void mark({ all: true })}>Mark all as read</button>}</div>
      <div style={{ maxHeight: 420, overflowY: "auto" }}>
        {error ? <p className={s.fieldError} style={{ padding: 14, margin: 0 }}>Notifications could not be loaded.</p>
          : items === null ? <p className={s.muted} style={{ padding: 14, margin: 0 }}>Loading…</p>
          : !items.length ? <div className={s.empty} style={{ padding: 28 }}><h3>You&apos;re all caught up</h3><p>Failed payments, expiring trials, overdue invoices and security alerts appear here.</p></div>
          : items.map(n => <Link key={n.key} href={n.href} className={cx(s.notif, !n.read && s.notifUnread)} onClick={() => { setOpen(false); if (!n.read) void mark({ keys: [n.key] }); }}>
              <span className={s.dot} style={{ marginTop: 6, background: n.read ? undefined : n.tone === "warning" || n.tone === "critical" ? "var(--c-red)" : "var(--c-accent)" }}/>
              <div><div className={s.between}><strong>{n.title}</strong><span className={s.faint} style={{ fontSize: 11 }}>{relative(n.at, now)}</span></div><p>{n.body}</p></div></Link>)}
      </div>
    </div>}
  </div>;
}

function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return <button type="button" className={cx(s.btn, s.ghost, s.iconBtn, s.themeToggle)}
    aria-label={label} title={label} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
    {theme === "dark" ? <Sun size={18}/> : <Moon size={18}/>}
  </button>;
}

function ProfileMenu({ email, userId }: { email: string; userId: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside(open, close);
  return <div className={s.menuWrap} ref={ref}>
    <button type="button" className={cx(s.btn, s.ghost)} style={{ padding: "0 6px" }} aria-label="Account menu" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <span className={s.avatar} style={{ width: 28, height: 28 }}>{email.slice(0, 1).toUpperCase()}</span></button>
    {open && <div className={s.menu} role="menu" style={{ minWidth: 240 }}>
      <div className={s.menuHead}><strong>Platform owner</strong>{email}</div>
      <div className={s.menuSep}/>
      <Link role="menuitem" className={s.menuItem} href="/platform-admin/settings?tab=account" onClick={close}><UserRound size={15}/>Account details</Link>
      <Link role="menuitem" className={s.menuItem} href="/platform-admin/settings?tab=security" onClick={close}><ShieldCheck size={15}/>Security settings</Link>
      <Link role="menuitem" className={s.menuItem} href={`/platform-admin/users/${userId}?tab=security`} onClick={close}><KeyRound size={15}/>Active sessions</Link>
      <div className={s.menuSep}/>
      <form action={consoleSignOut}><button role="menuitem" className={cx(s.menuItem, s.menuDanger)}><LogOut size={15}/>Sign out</button></form>
    </div>}
  </div>;
}

export function CloseIcon() { return <X size={15}/>; }
