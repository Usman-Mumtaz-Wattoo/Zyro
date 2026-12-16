import Link from "next/link";
import Image from "next/image";
import { ArrowDown, ArrowRight, BarChart3, Boxes, CreditCard, MapPin, Receipt, ShieldCheck, Users } from "lucide-react";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { TourExperience } from "./tour-experience";
import styles from "./tour.module.css";

export const metadata = { title: "Product tour", description: "Experience ZYRO sales, stock, reporting, branches and team access with an interactive sample business." };

const chapters = [
  { id: "pos", label: "Point of sale", Icon: CreditCard }, { id: "inventory", label: "Inventory", Icon: Boxes },
  { id: "sales", label: "Sales", Icon: Receipt }, { id: "analytics", label: "Analytics", Icon: BarChart3 },
  { id: "branches", label: "Branches", Icon: MapPin }, { id: "team", label: "Team", Icon: ShieldCheck },
  { id: "operations", label: "Operations", Icon: Users },
];

export default function ProductTour() {
  const configured = Boolean(getSupabaseConfig());
  return <div className={styles.page} id="top">
    <a className={styles.skip} href="#experience">Skip to the product experience</a>
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label="ZYRO home"><Image src="/brand/zyro-dark.svg" alt="ZYRO" width={108} height={32} className={styles.logo} priority /></Link>
      <nav className={styles.siteNav} aria-label="Main navigation"><Link href="/">Home</Link><Link href="/#tour">Features</Link><Link href="/product-tour" aria-current="page">Product tour</Link><Link href="/#pricing">Pricing</Link><Link href="/login">Sign in</Link></nav>
      <div className={styles.navTools}>{configured && <Link href="/pricing/select?plan=starter&interval=monthly" prefetch={false} className={styles.headerCta}>Start Free Trial <ArrowRight size={16}/></Link>}<AuthThemeToggle /></div>
    </header>
    <main>
      <section className={styles.hero} aria-labelledby="tour-title"><div className={styles.heroGrid} aria-hidden="true"/><div className={styles.heroGlow} aria-hidden="true"/>
        <div className={styles.heroCopy}><span className={styles.eyebrow}>ZYRO / THE INTERACTIVE TOUR</span><h1 id="tour-title">Everything Your Business Needs. <em>One Intelligent Platform.</em></h1>
          <p>Explore how ZYRO simplifies sales, inventory, operations, teams, and business intelligence through one connected platform.</p>
          <div className={styles.actions}>{configured ? <Link href="/pricing/select?plan=starter&interval=monthly" prefetch={false} className={styles.primary}>Start Free Trial <ArrowRight size={18}/></Link> : <span className={styles.unavailable} role="status">Workspace registration is currently unavailable.</span>}<a href="#experience" className={styles.secondary}>Explore the Platform <ArrowDown size={18}/></a></div>
          <span className={styles.heroFoot}>FROM THE FIRST TRANSACTION TO COMPLETE BUSINESS CONTROL</span></div>
        <div className={styles.heroVisual} aria-label="Illustration of a sample ZYRO business dashboard"><div className={styles.heroWindow}><div className={styles.windowHead}><span>● ● ●</span><strong>ZYRO / overview</strong><span>LIVE PREVIEW</span></div><div className={styles.heroWindowBody}><div className={styles.heroSide}>Z<br/>⌂<br/>▦<br/>◫<br/>♧</div><div className={styles.heroStats}><span>BUSINESS OVERVIEW</span><h3>Good morning, Usman.</h3><div className={styles.statTiles}><div><small>Revenue today</small><b>Rs 482,300</b><i>↗ 18.4%</i></div><div><small>Transactions</small><b>128</b><i>↗ 12.3%</i></div></div><div className={styles.heroBars} aria-hidden="true">{[25,39,33,58,47,70,63,79,69,91,75,100].map((h,i)=><i key={i} style={{height:`${h}%`}}/>)}</div></div></div></div>
          <div className={`${styles.floatCard} ${styles.floatOne}`}><Receipt size={19}/><div><small>SALE COMPLETE</small><b>Rs 6,930</b></div></div><div className={`${styles.floatCard} ${styles.floatTwo}`}><Boxes size={19}/><div><small>STOCK VISIBILITY</small><b>5 branches</b></div></div><div className={`${styles.floatCard} ${styles.floatThree}`}><BarChart3 size={19}/><div><small>PERFORMANCE</small><b>+18.4%</b></div></div></div>
        <a href="#experience" className={styles.scrollCue}>SCROLL TO EXPERIENCE <ArrowDown size={15}/></a>
      </section>
      <div className={styles.experience} id="experience"><div className={styles.chapterIntro}><span className={styles.eyebrow}>THE CONNECTED JOURNEY</span><h2>One sale. <em>A whole business in motion.</em></h2><p>Explore a sample shop. Add an item, complete a checkout, then see how the rest of the business comes together.</p></div>
        <nav className={styles.chapterNav} aria-label="Explore product features">{chapters.map(({id,label,Icon})=><a key={id} href={`#${id}`} data-tour-link={id}><Icon size={16}/><span>{label}</span></a>)}</nav><TourExperience /></div>
      <section className={styles.final} id="start-trial" aria-labelledby="final-title"><div className={styles.finalOrb} aria-hidden="true">Z</div><span className={styles.eyebrow}>YOUR NEXT CHAPTER STARTS HERE</span><h2 id="final-title">Ready to Take Control of Your Business?</h2><p>Bring your sales, inventory, teams, and operations together with ZYRO.</p><div className={styles.actions}>{configured ? <Link href="/pricing/select?plan=starter&interval=monthly" prefetch={false} className={styles.primary}>Start Free Trial <ArrowRight size={18}/></Link> : <span className={styles.unavailable} role="status">Workspace registration is currently unavailable.</span>}<Link href="/" className={styles.secondary}>Back to Home</Link></div></section>
    </main><footer className={styles.footer}><Link href="/">ZYRO</Link><span>One intelligent platform for every part of your business.</span><div><Link href="/about">About</Link><Link href="/contact">Contact</Link><Link href="/privacy">Privacy</Link></div></footer>
  </div>;
}
