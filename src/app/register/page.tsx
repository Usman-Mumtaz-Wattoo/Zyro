import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";

import { AuthForm } from "@/features/auth/auth-form";
import { signInWithGoogle } from "@/features/auth/actions";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { invitationNext } from "@/features/auth/invite-next";

export const metadata = { title: "Create an account" };

export default async function Register({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = invitationNext((await searchParams).next);
  const inviteNext = next === "/workspace" ? undefined : next;
  const configured = Boolean(getSupabaseConfig());
  return <main className="login-scene">
    <AuthThemeToggle />
    <div className="login-stage">
      <span className="login-decor decor-question" aria-hidden="true">?</span>
      <span className="login-decor decor-right" aria-hidden="true">?</span>
      <span className="login-decor decor-ring" aria-hidden="true" />
      <span className="login-decor decor-waves" aria-hidden="true"><svg viewBox="0 0 142 68" fill="none"><path d="M8 19c22-17 34 16 58 0s34-2 45 1 16 0 23-4M16 48c22-17 34 16 58 0s34-2 45 1 16 0 23-4" stroke="currentColor" strokeWidth="14" strokeLinecap="round" /></svg></span>
      <section className="login-card" aria-labelledby="signup-title">
        <Link href="/" className="login-brand"><BrandLogo onDark /></Link>
        <h1 id="signup-title">Sign up</h1>
        <p className="signup-description">{next.startsWith("/invite?") ? "Create your account to join your team." : "Create your account to set up your business."}</p>
        <AuthForm mode="register" configured={configured} next={inviteNext} />
        <div className="login-divider">or continue with</div>
        <form action={signInWithGoogle}>{inviteNext && <input type="hidden" name="next" value={inviteNext} />}<button className="google-sign-in" type="submit" disabled={!configured}><span className="google-mark" aria-hidden="true">G</span> Google</button></form>
        <div className="login-card-footer">Already have an account? <Link href={inviteNext ? `/login?next=${encodeURIComponent(inviteNext)}` : "/login"}>Sign in</Link></div>
      </section>
    </div>
  </main>;
}
