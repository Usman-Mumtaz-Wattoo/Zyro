import Image from "next/image";
import { Check, LockKeyhole, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { signOut } from "@/features/auth/actions";
import { requireOwnerChallenge } from "@/features/platform/access";
import { VerificationForm } from "@/features/platform/verification-form";
import styles from "./verification.module.css";

export const metadata = { title: "Owner verification", robots: { index: false, follow: false } };
export default async function VerificationPage() {
  const { user } = await requireOwnerChallenge();
  const verified = user.factors?.filter(f=>f.status === "verified") ?? [];
  return <main className={styles.scene}>
    <AuthThemeToggle />
    <aside className={styles.story} aria-label="Control Center security">
      <div className={styles.art}><Image src="/landing/counter.webp" alt="" fill sizes="(max-width: 960px) 100vw, 50vw" priority /></div>
      <div className={styles.storyTop}><div className={styles.storyLogo}><BrandLogo onDark /></div><span className={styles.secure}><LockKeyhole size={14} /> PRIVATE ACCESS</span></div>
      <div className={styles.storyCopy}>
        <span className={styles.kicker}>ZYRO CONTROL CENTER</span>
        <h1>One secure step.<br /><em>Complete control.</em></h1>
        <p>Your business platform stays protected by an extra check before you enter the private Control Center.</p>
      </div>
      <div className={styles.storyFoot}><span className={styles.footIcon}><ShieldCheck size={19} /></span><span><strong>Protected administrator access</strong><small>Only your verified session can continue.</small></span></div>
    </aside>
    <div className={styles.panel}>
      <section className={styles.card} aria-labelledby="verification-title">
        <div className={styles.cardLogo}><span className={styles.logoLight}><BrandLogo /></span><span className={styles.logoDark}><BrandLogo onDark /></span></div>
        <div className={styles.badgeIcon}><ShieldCheck size={24} /></div>
        <span className={styles.cardKicker}>SECOND STEP OF SIGN IN</span>
        <h2 id="verification-title">Verify your identity</h2>
        <p className={styles.intro}>Use an authenticator to open the private Control Center.</p>
        <div className={styles.formArea}><VerificationForm hasVerified={verified.length > 0} factors={verified.filter(f=>f.factor_type==="totp").map(f=>({id:f.id,name:f.friendly_name || "Authenticator"}))}/></div>
        <form className={styles.signOut} action={signOut}><button className="button secondary">Sign out</button></form>
        <p className={styles.help}><Check size={14} />Your authenticator code is never shared with ZYRO staff.</p>
      </section>
      <p className={styles.legal}><LockKeyhole size={13} />Protected with authenticator verification.</p>
    </div>
  </main>;
}
