import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Info, Inbox, RotateCw, TriangleAlert } from "lucide-react";
import s from "./console.module.css";
import { count, labelFor, toneFor, type Tone } from "./format";
import type { Params } from "./data";

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const toneClass: Record<Tone, string> = { green: s.tGreen, blue: s.tBlue, amber: s.tAmber, orange: s.tOrange, red: s.tRed, gray: s.tGray, indigo: s.tIndigo };

export function PageHeader({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return <header className={s.pageHeader}>
    <div><h1 className={s.pageTitle}>{title}</h1>{description && <p className={s.pageSub}>{description}</p>}{children}</div>
    {actions && <div className={s.pageActions}>{actions}</div>}
  </header>;
}

export function Card({ title, description, actions, children, flush, className, id }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string; id?: string;
}) {
  return <section className={cx(s.card, className)} id={id}>
    {(title || actions) && <div className={s.cardHeader}><div>{title && <h2 className={s.cardTitle}>{title}</h2>}{description && <p className={s.cardDesc}>{description}</p>}</div>{actions && <div className={s.row}>{actions}</div>}</div>}
    <div className={flush ? s.cardFlush : s.cardBody}>{children}</div>
  </section>;
}

export function Badge({ status, label, tone, plain }: { status?: string | null; label?: string; tone?: Tone; plain?: boolean }) {
  return <span className={cx(s.badge, toneClass[tone ?? toneFor(status)], plain && s.badgePlain)}>{label ?? labelFor(status)}</span>;
}
export const TestTag = () => <span className={s.testTag} title="Sandbox test data — excluded from financial reporting">TEST DATA</span>;

export function Delta({ current, previous, invert, suffix = "%" }: { current: number | null | undefined; previous: number | null | undefined; invert?: boolean; suffix?: string }) {
  if (current === null || current === undefined || previous === null || previous === undefined) return <span className={cx(s.delta, s.deltaFlat)}>No comparison</span>;
  if (previous === 0) return <span className={cx(s.delta, s.deltaFlat)}>{current === 0 ? "No change" : "All new in 30 days"}</span>;
  const change = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(change) < 0.05) return <span className={cx(s.delta, s.deltaFlat)}>No change</span>;
  const good = invert ? change < 0 : change > 0;
  return <span className={cx(s.delta, good ? s.deltaUp : s.deltaDown)} title="Compared with 30 days ago">
    {change > 0 ? <ArrowUp size={12}/> : <ArrowDown size={12}/>}{Math.abs(change).toFixed(1)}{suffix}<span className={s.faint} style={{ fontWeight: 500 }}>&nbsp;vs 30d</span>
  </span>;
}

export function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points), span = max - min || 1;
  const coords = points.map((p, i) => `${(i / (points.length - 1)) * 84},${24 - ((p - min) / span) * 22}`);
  return <svg className={s.spark} viewBox="0 0 84 26" aria-hidden="true" preserveAspectRatio="none">
    <polyline points={coords.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
  </svg>;
}

export function Kpi({ label, value, hint, href, delta, spark }: { label: string; value: ReactNode; hint: string; href?: string; delta?: ReactNode; spark?: number[] }) {
  const body = <>
    <span className={s.kpiLabel}>{label}<span className={s.info} title={hint} aria-label={hint}><Info size={12}/></span></span>
    <span className={s.kpiValue}>{value}</span>
    <span className={s.kpiFoot}>{delta ?? <span/>}{spark && <Sparkline points={spark}/>}</span>
  </>;
  return href ? <Link href={href} className={s.kpi}>{body}</Link> : <div className={s.kpi}>{body}</div>;
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return <div className={s.empty}><span className={s.emptyIcon}>{icon ?? <Inbox size={18}/>}</span><h3>{title}</h3>{body && <p>{body}</p>}{action}</div>;
}

export function ErrorState({ message, retryHref }: { message: string; retryHref?: string }) {
  return <div className={s.empty} role="alert"><span className={s.emptyIcon}><TriangleAlert size={18}/></span><h3>Unable to load</h3><p>{message}</p>
    {retryHref && <Link href={retryHref} className={cx(s.btn, s.secondary, s.sm)}><RotateCw size={13}/>Retry</Link>}</div>;
}

export function Callout({ tone = "info", children, icon }: { tone?: "info" | "warn" | "danger"; children: ReactNode; icon?: ReactNode }) {
  return <div className={cx(s.callout, tone === "warn" && s.calloutWarn, tone === "danger" && s.calloutDanger, tone === "info" && s.calloutInfo)} role={tone === "danger" ? "alert" : undefined}>
    {icon ?? (tone === "info" ? <Info size={15}/> : <AlertTriangle size={15}/>)}<div>{children}</div></div>;
}

export function href(base: string, sp: Params, overrides: Record<string, string | undefined | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v !== "") q.set(k, v);
  for (const [k, v] of Object.entries(overrides)) { if (v === undefined || v === null || v === "") q.delete(k); else q.set(k, v); }
  const str = q.toString();
  return str ? `${base}?${str}` : base;
}

export function SortHeader({ label, field, sp, base, right, defaultDesc = true }: { label: string; field: string; sp: Params; base: string; right?: boolean; defaultDesc?: boolean }) {
  const active = sp.sort === field;
  const desc = active ? sp.dir !== "asc" : defaultDesc;
  const next = active ? (desc ? "asc" : "desc") : (defaultDesc ? "desc" : "asc");
  return <th className={right ? s.right : undefined} aria-sort={active ? (desc ? "descending" : "ascending") : undefined}>
    <Link className={cx(s.sortLink, active && s.sortActive)} href={href(base, sp, { sort: field, dir: next, page: null })}>
      {label}{active ? (desc ? <ArrowDown size={12}/> : <ArrowUp size={12}/>) : <ArrowUpDown size={11} opacity={0.45}/>}
    </Link></th>;
}

export function Pager({ total, page, pageSize, sp, base }: { total: number; page: number; pageSize: number; sp: Params; base: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1, to = Math.min(total, page * pageSize);
  return <nav className={s.pager} aria-label="Pagination">
    <span className={s.tabular}>{total === 0 ? "No results" : `${count(from)}–${count(to)} of ${count(total)}`}</span>
    <span className={s.pagerBtns}>
      {page > 1 ? <Link className={cx(s.btn, s.secondary, s.sm)} href={href(base, sp, { page: String(page - 1) })}><ChevronLeft size={14}/>Previous</Link>
        : <span className={cx(s.btn, s.secondary, s.sm)} aria-disabled="true"><ChevronLeft size={14}/>Previous</span>}
      {page < pages ? <Link className={cx(s.btn, s.secondary, s.sm)} href={href(base, sp, { page: String(page + 1) })}>Next<ChevronRight size={14}/></Link>
        : <span className={cx(s.btn, s.secondary, s.sm)} aria-disabled="true">Next<ChevronRight size={14}/></span>}
    </span>
  </nav>;
}

export function Tabs({ items }: { items: { href: string; label: string; active: boolean; count?: number | null }[] }) {
  return <nav className={s.tabs} aria-label="Sections">{items.map(t => <Link key={t.href} href={t.href} className={cx(s.tab, t.active && s.tabActive)} aria-current={t.active ? "page" : undefined}>
    {t.label}{typeof t.count === "number" && <span className={s.faint}> {t.count}</span>}</Link>)}</nav>;
}

export function Segmented({ items }: { items: { href: string; label: string; active: boolean }[] }) {
  return <div className={s.segmented}>{items.map(i => <Link key={i.href} href={i.href} className={i.active ? s.segActive : undefined} aria-current={i.active ? "true" : undefined}>{i.label}</Link>)}</div>;
}

export function DL({ items }: { items: [string, ReactNode][] }) {
  return <dl className={s.dl}>{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? "—"}</dd></div>)}</dl>;
}

export function Meter({ used, limit }: { used: number; limit: number | null | undefined }) {
  if (limit === null || limit === undefined) return <span className={s.muted}>{count(used)} · unlimited</span>;
  const pct = limit === 0 ? 100 : Math.min(100, (used / limit) * 100);
  return <div style={{ display: "grid", gap: 5, minWidth: 160 }}>
    <span className={s.tabular}>{count(used)} <span className={s.muted}>of {count(limit)}</span></span>
    <div className={cx(s.meter, pct >= 100 ? s.meterFull : pct >= 80 && s.meterWarn)}><span style={{ width: `${pct}%` }}/></div>
  </div>;
}

export function BarList({ items, empty = "No data" }: { items: { label: string; value: number; display: string }[]; empty?: string }) {
  const max = Math.max(...items.map(i => i.value), 0);
  if (!items.length || max === 0) return <p className={s.muted} style={{ margin: 0 }}>{empty}</p>;
  return <div className={s.bars}>{items.map(i => <div className={s.barRow} key={i.label}>
    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={i.label}>{i.label}</span>
    <span className={s.barTrack}><span style={{ width: `${(i.value / max) * 100}%` }}/></span>
    <span className={s.tabular} style={{ textAlign: "right" }}>{i.display}</span></div>)}</div>;
}

export function Cell({ title, sub, href: link }: { title: ReactNode; sub?: ReactNode; href?: string }) {
  const body = <span className={s.cellMain}><strong>{title}</strong>{sub && <span>{sub}</span>}</span>;
  return link ? <Link href={link} className={s.rowLink}>{body}</Link> : body;
}

export { s as styles };
