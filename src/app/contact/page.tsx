import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Clock, Mail, MessageCircle, Phone, ShieldQuestion } from "lucide-react";
import { SiteHero, SitePage } from "@/features/site/site-chrome";
import { ContactForm } from "@/features/site/contact-form";
import { company } from "@/features/site/company";
import styles from "@/features/site/site.module.css";

export const metadata: Metadata = {
  title: "Contact ZYRO",
  description: `Talk to the ZYRO team by email, phone or WhatsApp. ${company.email} · ${company.phoneDisplay}`,
};

export default function ContactPage() {
  const channels = [
    { icon: Mail, title: "Email", value: company.email, href: `mailto:${company.email}`, external: false },
    { icon: Phone, title: "Call", value: company.phoneDisplay, href: company.phoneHref, external: false },
    { icon: MessageCircle, title: "WhatsApp", value: `Message ${company.phoneDisplay}`, href: company.whatsapp, external: true },
  ];
  return <SitePage current="contact" hero={<SiteHero kicker="Contact us" title="Let's talk about" accent="your shop." lede="Questions about plans, help setting up your branches, or something not working the way it should? Reach the ZYRO team directly. A real person reads every message."
    meta={<><span className={styles.chip}><Clock size={15} aria-hidden="true" /> Replies within one working day</span><span className={styles.chip}><Phone size={15} aria-hidden="true" /> Call or WhatsApp</span></>} />}>
    <div className={styles.contactGrid}>
      <div className={styles.channels}>
        <div className={styles.sectionHead} style={{ marginBottom: 8 }}>
          <span className={styles.kicker}>Reach us directly</span>
          <h2 className={styles.h2}>Pick what <em>suits you.</em></h2>
        </div>
        {channels.map(c => <a key={c.title} className={styles.channel} href={c.href} {...(c.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          <div className={styles.cardIcon}><c.icon size={22} aria-hidden="true" /></div>
          <div><strong>{c.title}</strong><span>{c.value}</span></div>
          <ArrowUpRight size={18} aria-hidden="true" />
        </a>)}
        <div className={styles.card}>
          <div className={styles.cardIcon}><ShieldQuestion size={22} aria-hidden="true" /></div>
          <h3>Already a customer?</h3>
          <p>Include your business name and the email you sign in with, so we can find your account quickly. Never share your password, even with us. For quick answers, see the <Link href="/faq" style={{ fontWeight: 650 }}>FAQ</Link>.</p>
        </div>
      </div>
      <div className={styles.formCard}>
        <div className={styles.sectionHead} style={{ marginBottom: 22 }}>
          <span className={styles.kicker}>Send a message</span>
          <h2 className={styles.h2} style={{ fontSize: "clamp(28px, 2.6vw, 40px)" }}>Tell us what you need.</h2>
        </div>
        <ContactForm />
      </div>
    </div>
  </SitePage>;
}
