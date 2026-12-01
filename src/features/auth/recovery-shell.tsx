import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Check, LockKeyhole } from "lucide-react";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { BrandLogo } from "@/components/brand-logo";
import s from "./recovery.module.css";

const STEPS = [
  { title: "Request a recovery link", text: "Enter the email address on your ZYRO account." },
  { title: "Open the email", text: "Use the secure, single-use link we send you." },
  { title: "Choose a new password", text: "Set a strong password and return to your workspace." },
];

/** Split-screen layout shared by the password reset and new-password pages. */
export function RecoveryShell({ step, headline, accent, lede, children }: {
  step: 1 | 2 | 3; headline: string; accent: string; lede: string; children: ReactNode;
}) {
  return <main className={s.scene}>
    <AuthThemeToggle />
    <aside className={s.story} aria-label="Account recovery">
      <div className={s.art}><Image src="/landing/counter.webp" alt="" fill sizes="50vw" priority /></div>
      <div className={s.storyTop}>
        <Link href="/" aria-label="ZYRO home"><BrandLogo onDark /></Link>
        <span className={s.secure}><LockKeyhole size={13} />Secure recovery</span>
      </div>
      <div>
        <span className={s.kicker}>ZYRO · Account recovery</span>
        <h1 className={s.headline}>{headline}<br /><em>{accent}</em></h1>
        <p className={s.lede}>{lede}</p>
      </div>
      <ol className={s.steps}>{STEPS.map((item, i) => {
        const n = i + 1;
        const cls = n < step ? s.stepDone : n === step ? s.stepCurrent : "";
        return <li key={item.title} className={`${s.step} ${cls}`} aria-current={n === step ? "step" : undefined}>
          <span className={s.dot}>{n < step ? <Check size={16} /> : n}</span>
          <div><strong>{item.title}</strong><span>{item.text}</span></div>
        </li>;
      })}</ol>
    </aside>
    <div className={s.panel}>
      <section className={s.card}>
        <Link href="/" className={s.logo} aria-label="ZYRO home">
          <span className={s.logoLight}><BrandLogo /></span><span className={s.logoDark}><BrandLogo onDark /></span>
        </Link>
        {children}
      </section>
      <p className={s.legal}><LockKeyhole size={12} />Recovery emails are sent by ZYRO through Supabase Auth. We never ask for your password by email.</p>
    </div>
  </main>;
}
