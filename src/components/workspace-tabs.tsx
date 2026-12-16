import Link from "next/link";

export function WorkspaceTabs({ label, selected, tabs }: { label: string; selected: string; tabs: ReadonlyArray<readonly [string, string]> }) {
  return <nav className="header-actions workspace-tabs" aria-label={label}>
    {tabs.map(([href, title]) => <Link key={href} prefetch={false} href={href} aria-current={href === selected ? "page" : undefined}
      className={href === selected ? "button" : "button secondary"}>{title}</Link>)}
  </nav>;
}
