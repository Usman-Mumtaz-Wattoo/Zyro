import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { SiteHero, SitePage } from "@/features/site/site-chrome";
import { company } from "@/features/site/company";
import styles from "@/features/site/site.module.css";

export const metadata: Metadata = {
  title: "Frequently asked questions · ZYRO",
  description: "Answers about ZYRO plans, the free trial, payments, branches, team access, tax settings and your data.",
};

const groups: { title: string; items: [string, ReactNode][] }[] = [
  { title: "Getting started", items: [
    ["What is ZYRO?", "ZYRO is a cloud point of sale platform for retailers. It brings checkout, inventory, branches, team access, tax settings and reports into one workspace that runs in your web browser."],
    ["Do I need special hardware?", "No. ZYRO works in a modern browser on a computer, tablet or phone. A standard USB or Bluetooth barcode scanner that types into the browser works for scanning, and receipts print through your browser's print dialog."],
    ["How do I create an account?", <>Choose a plan on the <Link href="/#pricing">pricing section</Link> and register your business. You can sign up with your email address or with Google. The person who registers becomes the business owner and can invite the rest of the team.</>],
    ["Does ZYRO work without internet?", "ZYRO is a cloud service, so a working internet connection is needed to record sales and keep stock in sync across branches and devices."],
  ] },
  { title: "Plans, trial and billing", items: [
    ["Is there a free trial?", "Yes. The Starter plan includes a 14-day free trial, which starts after Rs. 0 card verification through Safepay. Other plans start once payment is confirmed. There is no permanent free plan."],
    ["Will I be charged automatically when the trial ends?", "No. ZYRO does not charge you automatically. When the trial ends, subscription features pause until you confirm a payment. Your data is kept so you can pick up where you left off."],
    ["How can I pay?", <>Subscriptions are currently paid by bank transfer or another method confirmed by the ZYRO team, after which your plan is activated. Online card payments are being prepared and are not live yet. Contact <a href={`mailto:${company.email}`}>{company.email}</a> for payment details.</>],
    ["Can I change or cancel my plan?", <>Yes. Contact us to upgrade, downgrade or cancel. Cancelling stops the next renewal; you keep access until the end of the period you have paid for. See the <Link href="/refund-policy">refund and cancellation policy</Link> for the details.</>],
    ["Are prices shown in rupees?", "Yes. Plans are priced in Pakistani rupees (PKR), monthly or yearly, as shown in the pricing section."],
  ] },
  { title: "Using ZYRO", items: [
    ["Can I run more than one branch?", "Yes. Each branch keeps its own stock and sales, and owners can see all branches together. How many branches you can add depends on your plan."],
    ["Can I control what my staff can see?", "Yes. Team members are invited with a role (manager, inventory manager, cashier or accountant) and can be limited to specific branches, and each role only sees the screens and actions it needs."],
    ["Does ZYRO support FBR and PRA tax?", "ZYRO lets you configure FBR and PRA tax settings and rates for your business. You remain responsible for registering with the tax authorities and for choosing the correct settings; we recommend confirming them with your tax adviser."],
  ] },
  { title: "Security and your data", items: [
    ["Who owns my business data?", <>You do. We process it only to provide the service, we do not sell it, and you can ask us to export or delete it. Read the <Link href="/privacy">privacy policy</Link> for full details.</>],
    ["How is my data protected?", "Data travels over encrypted connections, each business is separated from every other at the database level, and access inside your business follows the roles you assign."],
    ["I forgot my password. What now?", <>Use <Link href="/forgot-password">reset password</Link>. We will email you a secure link to choose a new one. ZYRO staff will never ask for your password.</>],
  ] },
];

export default function FaqPage() {
  return <SitePage current="faq" hero={<SiteHero kicker="FAQ" title="Questions," accent="answered." lede="Everything shop owners usually ask before and after they start with ZYRO. Can't find yours? Ask us directly." />}>
    {groups.map(g => <section key={g.title} className={styles.faqGroup}>
      <h2>{g.title}</h2>
      <div className={styles.faq}>
        {g.items.map(([q, a]) => <details key={q}><summary>{q}<Plus size={20} aria-hidden="true" /></summary><div>{a}</div></details>)}
      </div>
    </section>)}
    <section className={styles.section}>
      <div className={`${styles.navy} ${styles.ctaBand}`}>
        <div className={styles.sectionHead} style={{ marginBottom: 0 }}>
          <span className={styles.kicker}>Still curious?</span>
          <h2 className={styles.h2}>We are a message away.</h2>
        </div>
        <div className={styles.actions}><Link className={`${styles.btn} ${styles.btnIce}`} href="/contact">Contact the team <ArrowRight size={17} /></Link></div>
      </div>
    </section>
  </SitePage>;
}
