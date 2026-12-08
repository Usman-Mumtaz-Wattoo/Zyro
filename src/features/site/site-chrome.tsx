import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight, Mail, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { brand } from "@/lib/brand";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { company } from "./company";
import styles from "./site.module.css";

type NavKey = "about" | "contact" | "faq" | "legal";

export function SiteHeader({ current }: { current?: NavKey }) {
  const here = (key: NavKey) => (current === key ? "page" : undefined);
  return <header className={styles.header}>
    <Link href="/" aria-label={`${brand.name} home`}><BrandLogo onDark /></Link>
    <nav className={styles.nav} aria-label="Main navigation">
      <Link className={styles.hideSm} href="/#pricing">Pricing</Link>
      <Link href="/about" aria-current={here("about")}>About</Link>
      <Link href="/contact" aria-current={here("contact")}>Contact</Link>
      <Link className={styles.hideSm} href="/faq" aria-current={here("faq")}>FAQ</Link>
      <Link className={styles.navCta} href="/login">Sign in</Link>
      <AuthThemeToggle />
    </nav>
  </header>;
}

export function SiteHero({ kicker, title, accent, lede, meta }: { kicker: string; title: string; accent?: string; lede: string; meta?: ReactNode }) {
  return <section className={styles.hero}>
    <span className={styles.kicker}>{kicker}</span>
    <h1 className={styles.heroTitle}>{title}{accent && <> <em>{accent}</em></>}</h1>
    <p className={styles.heroLede}>{lede}</p>
    {meta && <div className={styles.heroMeta}>{meta}</div>}
  </section>;
}

/** Full public page: header, hero, content and footer. */
export function SitePage({ current, hero, children }: { current?: NavKey; hero: ReactNode; children: ReactNode }) {
  return <div className={styles.page} id="top">
    <SiteHeader current={current} />
    <main>{hero}<div className={styles.main}>{children}</div></main>
    <SiteFooter />
  </div>;
}

export function SiteFooter({ configured = Boolean(getSupabaseConfig()) }: { configured?: boolean }) {
  const columns: { title: string; links: [string, string][] }[] = [
    { title: "Product", links: [["Workspace", "/#tour"], ["Inventory", "/#inventory"], ["Checkout", "/#checkout"], ["Reports", "/#reports"], ["Branches", "/#branches"], ["Pricing", "/#pricing"], ["Product tour", "/product-tour"]] },
    { title: "Company", links: [["About ZYRO", "/about"], ["Contact us", "/contact"], ["FAQ", "/faq"]] },
    { title: "Legal", links: [["Privacy policy", "/privacy"], ["Terms of service", "/terms"], ["Refund & cancellation", "/refund-policy"]] },
    { title: "Account", links: [["Sign in", "/login"], ...(configured ? [["Create account", "/register"] as [string, string]] : []), ["Reset password", "/forgot-password"]] },
  ];
  return <footer className={styles.footer}>
    <div className={styles.footerGlow} aria-hidden="true" />
    <div className={styles.footerTop}>
      <div className={styles.footerBrand}>
        <Link href="/" aria-label={`${brand.name} home`}><BrandLogo onDark /></Link>
        <p>{brand.description}</p>
        <div className={styles.footerActions}>
          {configured && <Link className={`zyro-border-beam ${styles.fPrimary}`} href="/register">Get started <ArrowRight size={16} /></Link>}
          <Link className={`zyro-border-beam ${styles.fSecondary}`} href="/contact">Talk to us</Link>
        </div>
      </div>
      <nav className={styles.footerLinks} aria-label="Footer">
        {columns.map(col => <div key={col.title}><h3>{col.title}</h3><ul>{col.links.map(([label, href]) => <li key={label}><Link href={href}>{label}</Link></li>)}</ul></div>)}
      </nav>
    </div>
    <div className={styles.contactStrip}>
      <a className={styles.contactItem} href={`mailto:${company.email}`}><Mail aria-hidden="true" /><span><small>Email</small><strong>{company.email}</strong></span></a>
      <a className={styles.contactItem} href={company.phoneHref}><Phone aria-hidden="true" /><span><small>Call</small><strong>{company.phoneDisplay}</strong></span></a>
      <a className={styles.contactItem} href={company.whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" /><span><small>WhatsApp</small><strong>Chat with the team<ArrowUpRight size={13} aria-hidden="true" /></strong></span></a>
    </div>
    <div className={styles.footerBottom}>
      <span>© {new Date().getFullYear()} {brand.name}. {brand.tagline}</span>
      <span className={styles.footerNote}><ShieldCheck size={15} /> Built for retailers in {company.country}</span>
      <span className={styles.bottomLinks}><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/refund-policy">Refunds</Link></span>
      <a href="#top" className={`zyro-border-beam ${styles.toTop}`}><ArrowUp size={15} /> Back to top</a>
    </div>
  </footer>;
}
