import type { ReactNode } from "react";
import { CalendarCheck, FileText, MapPin } from "lucide-react";
import { SiteHero, SitePage } from "./site-chrome";
import { company } from "./company";
import styles from "./site.module.css";

export type LegalSection = { id: string; title: string; body: ReactNode };

export function LegalDoc({ kicker, title, accent, lede, summary, sections }: { kicker: string; title: string; accent: string; lede: string; summary: ReactNode; sections: LegalSection[] }) {
  return <SitePage current="legal" hero={<SiteHero kicker={kicker} title={title} accent={accent} lede={lede} meta={<>
    <span className={styles.chip}><CalendarCheck size={15} aria-hidden="true" /> Effective {company.policiesUpdated}</span>
    <span className={styles.chip}><MapPin size={15} aria-hidden="true" /> Governed by the laws of {company.country}</span>
    <span className={styles.chip}><FileText size={15} aria-hidden="true" /> {sections.length} sections</span>
  </>} />}>
    <div className={styles.legal}>
      <nav className={styles.toc} aria-label="On this page">
        <strong>On this page</strong>
        {sections.map((s, i) => <a key={s.id} href={`#${s.id}`}>{i + 1}. {s.title}</a>)}
      </nav>
      <article className={styles.doc}>
        <div className={styles.summary}><strong>In short</strong>{summary}</div>
        {sections.map((s, i) => <section key={s.id} id={s.id} className={styles.docSection} aria-labelledby={`${s.id}-h`}>
          <h2 id={`${s.id}-h`}><span>{String(i + 1).padStart(2, "0")}</span>{s.title}</h2>
          {s.body}
        </section>)}
      </article>
    </div>
  </SitePage>;
}

export function ContactLine() {
  return <p>Email <a href={`mailto:${company.email}`}>{company.email}</a> or call <a href={company.phoneHref}>{company.phoneDisplay}</a> (also on <a href={company.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>).</p>;
}
