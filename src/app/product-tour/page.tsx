import { BrandLogo } from "@/components/brand-logo";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { getSupabaseConfig } from "@/lib/supabase/config";
import brand from "../landing.module.css";
import styles from "./tour.module.css";

export const metadata = {
  title: "Product tour",
  description: "See how to stock your shelves, ring up a sale, print a receipt and manage another branch.",
};

const steps = [
  { id: "stock", label: "Stock", title: "Tell the till what’s on your shelves.", body: "Add each product’s name, selling price and barcode. If you have 12 boxes on the shelf, enter 12 as your opening stock and choose the branch where they belong.", note: "When a delivery arrives, receive it in Purchasing to add those units to the branch.", image: "stock", alt: "Blue cartons and kraft parcels arranged on shop shelves" },
  { id: "sell", label: "Checkout", title: "Scan it. Charge it. Hand over the receipt.", body: "Scan a barcode or find the item by name. Check the quantity, choose cash or card, and complete the sale. For exact cash, leave the amount received blank. If the customer gives you more, enter it to see their change.", note: "Print the bill at the counter, or open Sales History later to reprint the same invoice.", image: "receipt", alt: "A customer receipt curling out of a compact counter printer" },
  { id: "manage", label: "Branches", title: "Give each counter its own team.", body: "Create a branch for each shop. The owner can assign a manager and cashiers to a location. When you move products from one shop to another, record a stock transfer so each shelf count stays up to date.", note: "Open the dashboard to review sales, then open an invoice to see exactly what was sold.", image: "branches", alt: "A miniature pair of shopfronts with warmly lit windows" },
];

export default function ProductTour() {
  const configured = Boolean(getSupabaseConfig());
  return <div className={brand.page}>
    <a href="#guide" className={brand.skip}>Skip to the guide</a>
    <header className={brand.header}>
      <Link href="/" className={brand.brand}><BrandLogo onDark /></Link>
      <nav aria-label="Main navigation"><Link href="/">Home</Link><Link href="/login">Sign in</Link><AuthThemeToggle/></nav>
    </header>
    <main>
      <section className={styles.hero}>
        <div><span className={brand.kicker}>Product tour</span><h1>A day at<br/>the counter.</h1>
          <p>ZYRO is the till your team uses to sell things. It also keeps track of what’s on the shelf and which shop made each sale.</p>
          <a href="#guide" className={styles.start}>Walk through a sale <ArrowRight size={18}/></a>
        </div>
        <Image src="/product-tour/scan.webp" width={762} height={506} sizes="(max-width: 720px) 100vw, 56vw" alt="A cashier scanning the barcode on a carton" preload/>
      </section>
      <div id="guide" className={styles.guide}>
        <nav className={styles.index} aria-label="Jump to a topic">{steps.map(step=><a key={step.id} href={"#"+step.id}>{step.label}</a>)}</nav>
        {steps.map(step=><section key={step.id} id={step.id} className={styles.step}>
          <Image src={"/product-tour/"+step.image+".webp"} alt={step.alt} width={762} height={506} sizes="(max-width: 720px) 100vw, 45vw"/>
          <div><span className={brand.kicker}>{step.label}</span><h2>{step.title}</h2><p>{step.body}</p><p>{step.note}</p></div>
        </section>)}
      </div>
      <section className={styles.finish}><h2>Ready to open your counter?</h2><div className={brand.actions}>
        {configured ? <Link className={brand.primary} href="/register">Get started <ArrowRight size={18}/></Link> : <span role="status">Workspace registration is currently unavailable.</span>}
        <Link className={brand.secondary} href="/login">Sign in</Link>
      </div></section>
    </main>
  </div>;
}
