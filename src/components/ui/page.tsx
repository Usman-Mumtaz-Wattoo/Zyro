import type { ComponentType, ReactNode } from "react";

/** Thin wrappers over the existing ZYRO classes so new pages match older ones exactly. */
export function PageHeader({ icon: Icon, title, description, actions }: { icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>; title: string; description?: string; actions?: ReactNode }) {
  return <header className="section-banner">
    {Icon && <Icon aria-hidden className="section-symbol" />}
    <div><h1>{title}</h1>{description && <p className="muted">{description}</p>}</div>
    {actions && <div className="header-actions">{actions}</div>}
  </header>;
}
export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return <div className="metric-card"><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</div>;
}
export function EmptyState({ children }: { children: ReactNode }) { return <p className="empty-state">{children}</p>; }
export type Column<T> = { header: string; cell: (row: T) => ReactNode };
export function DataTable<T>({ columns, rows, rowKey, empty }: { columns: readonly Column<T>[]; rows: readonly T[]; rowKey: (row: T) => string; empty: string }) {
  return <div className="table-wrap">
    <table><thead><tr>{columns.map(c => <th key={c.header}>{c.header}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={rowKey(row)}>{columns.map(c => <td key={c.header}>{c.cell(row)}</td>)}</tr>)}</tbody></table>
    {!rows.length && <EmptyState>{empty}</EmptyState>}
  </div>;
}
