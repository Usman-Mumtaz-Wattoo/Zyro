"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import Image from "next/image";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import styles from "./journey.module.css";

const links = [
  { href: "/#tour", label: "Features" },
  { href: "/product-tour", label: "Product tour" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

export function LandingNav({ configured }: { configured: boolean }) {
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onResize = () => { if (window.innerWidth > 900) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => { html.style.overflow = previous; window.removeEventListener("keydown", onKey); window.removeEventListener("resize", onResize); };
  }, [open]);

  const close = () => setOpen(false);
  return <>
  <header className={`${styles.header} ${solid || open ? styles.solid : ""}`}>
    <Link href="/" className={styles.brand} aria-label="ZYRO home" onClick={close}><Image src="/brand/zyro-dark.svg" alt="ZYRO" width={108} height={32} className="zyro-logo" loading="eager" /></Link>
    <nav className={styles.nav} aria-label="Main navigation">
      {links.map(link => <Link key={link.href} className={styles.navLink} href={link.href}>{link.label}</Link>)}
      <Link className={styles.signIn} href="/login">Sign in</Link>
    </nav>
    <div className={styles.navTools}>
      {configured && <Link className={`zyro-border-beam ${styles.navCta}`} href="/pricing/select?plan=starter&interval=monthly" prefetch={false}>Start Free Trial <ArrowRight size={16} /></Link>}
      <AuthThemeToggle />
      <button type="button" className={styles.burger} aria-expanded={open} aria-controls="landing-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(value => !value)}>{open ? <X size={22} /> : <Menu size={22} />}</button>
    </div>
  </header>
  <div id="landing-menu" className={styles.sheet} data-open={open} inert={!open}>
      <nav aria-label="Mobile navigation">
        {links.map((link, i) => <Link key={link.href} href={link.href} onClick={close} style={{ "--i": i } as React.CSSProperties}>{link.label}</Link>)}
        <Link href="/login" onClick={close} style={{ "--i": links.length } as React.CSSProperties}>Sign in</Link>
      </nav>
      {configured && <Link className={`zyro-border-beam ${styles.sheetCta}`} href="/pricing/select?plan=starter&interval=monthly" prefetch={false} onClick={close}>Start Free Trial <ArrowRight size={18} /></Link>}
  </div>
  </>;
}
