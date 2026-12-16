import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Barcode, BarChart3, Boxes, Building2, CheckCircle2, HeartHandshake, Lock, Receipt, ShieldCheck, Sparkles, Store, Users } from "lucide-react";
import { SiteHero, SitePage } from "@/features/site/site-chrome";
import styles from "@/features/site/site.module.css";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "About ZYRO",
  description: "ZYRO is a point of sale platform built for retailers in Pakistan: sales, inventory, branches, team access and tax in one workspace.",
};

const capabilities = [
  { icon: Barcode, title: "Fast checkout", copy: "Scan barcodes, search products and complete a sale in a few taps, with clean receipts for every customer." },
  { icon: Boxes, title: "Inventory you can trust", copy: "Stock moves with every sale and purchase, so the count on screen matches the count on the shelf." },
  { icon: Building2, title: "Every branch, one view", copy: "Run one shop or several. Each branch keeps its own stock and sales, and the owner sees all of them together." },
  { icon: Users, title: "Roles for your team", copy: "Owners, managers and cashiers each get the tools their job needs, and nothing they should not touch." },
  { icon: Receipt, title: "Tax-ready invoices", copy: "Configure FBR and PRA tax settings for your business so invoices carry the right rates." },
  { icon: BarChart3, title: "Reports that answer questions", copy: "See what sold, what is running low and how each branch is doing, without exporting to a spreadsheet." },
];

const values = [
  { icon: Sparkles, title: "Simple at the counter", copy: "A cashier should be able to learn ZYRO in minutes. Busy hours leave no time for confusing screens." },
  { icon: Lock, title: "Your data stays yours", copy: "Each business is kept separate. We do not sell your data, and you can ask us to export or delete it." },
  { icon: HeartHandshake, title: "Honest pricing", copy: "Clear plans in rupees, a free trial on Starter, and no surprise charges. You pay only when you choose to." },
  { icon: ShieldCheck, title: "Security by default", copy: "Encrypted connections, row-level data separation and two-factor protection for platform administrators." },
];

export default function AboutPage() {
  const configured = Boolean(getSupabaseConfig());
  return <SitePage current="about" hero={<SiteHero kicker="About ZYRO" title="Built for the counter," accent="not the boardroom." lede="ZYRO is a point of sale platform for shops, stores and growing retail chains in Pakistan. We bring sales, stock, branches and your team into one calm workspace, so you can spend less time on paperwork and more time with customers." />}>
    <section className={styles.section}>
      <div className={styles.split}>
        <div className={styles.sectionHead}>
          <span className={styles.kicker}>Why we started</span>
          <h2 className={styles.h2}>Retail runs on details. <em>We keep them in one place.</em></h2>
        </div>
        <div>
          <p className={styles.prose}>Most shop owners we spoke to were juggling a cash register, a stock notebook, a spreadsheet and a WhatsApp group just to answer simple questions: what sold today, what is about to run out, and which branch needs attention.</p>
          <p className={styles.prose}>ZYRO replaces that patchwork with a single workspace that works in the browser on the devices you already have. Every sale updates stock, every branch reports in, and every teammate sees exactly what their role allows.</p>
          <p className={styles.prose}>We are a small team based in Pakistan, and we build for the way business is done here: rupee pricing, local tax settings and support you can reach by phone or WhatsApp.</p>
        </div>
      </div>
    </section>

    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <span className={styles.kicker}>What ZYRO does</span>
        <h2 className={styles.h2}>Everything the counter needs, <em>nothing it does not.</em></h2>
      </div>
      <div className={styles.grid3}>
        {capabilities.map(c => <article key={c.title} className={styles.card}><div className={styles.cardIcon}><c.icon size={22} aria-hidden="true" /></div><h3>{c.title}</h3><p>{c.copy}</p></article>)}
      </div>
    </section>

    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <span className={styles.kicker}>What we stand for</span>
        <h2 className={styles.h2}>Four promises <em>we build around.</em></h2>
      </div>
      <div className={styles.grid4}>
        {values.map(v => <article key={v.title} className={styles.card}><div className={styles.cardIcon}><v.icon size={22} aria-hidden="true" /></div><h3>{v.title}</h3><p>{v.copy}</p></article>)}
      </div>
    </section>

    <section className={styles.section}>
      <div className={styles.navy}>
        <div className={styles.split}>
          <div className={styles.sectionHead}>
            <span className={styles.kicker}>Who it is for</span>
            <h2 className={styles.h2}>From a single counter to a chain of stores.</h2>
            <p className={styles.prose}>ZYRO fits general stores, pharmacies, boutiques, electronics and mobile shops, bakeries and any retailer who sells from a counter.</p>
          </div>
          <ul className={styles.list}>
            {["Single-shop owners who want stock and sales off paper", "Growing businesses opening a second or third branch", "Owners who need to see the business while away from the shop", "Teams with cashiers and managers who need different access"].map(t => <li key={t}><CheckCircle2 size={20} aria-hidden="true" />{t}</li>)}
          </ul>
        </div>
      </div>
    </section>

    <section className={styles.section}>
      <div className={styles.ctaBand}>
        <div className={styles.sectionHead} style={{ marginBottom: 0 }}>
          <span className={styles.kicker}><Store size={14} aria-hidden="true" /> Ready when you are</span>
          <h2 className={styles.h2}>Bring your shop <em>into sync.</em></h2>
        </div>
        <div className={styles.actions}>
          {configured && <Link className={`${styles.btn} ${styles.btnPrimary}`} href="/pricing/select?plan=starter&interval=monthly" prefetch={false}>Start free trial <ArrowRight size={17} /></Link>}
          <Link className={`${styles.btn} ${styles.btnGhost}`} href="/contact">Talk to the team</Link>
        </div>
      </div>
    </section>
  </SitePage>;
}
