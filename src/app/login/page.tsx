import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { AuthForm } from "@/features/auth/auth-form";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";

import { signInWithGoogle } from "@/features/auth/actions";
import { invitationNext } from "@/features/auth/invite-next";
export const metadata = { title: "Sign in" };

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next: requestedNext } = await searchParams;
  const next = invitationNext(requestedNext);
  const inviteNext = next === "/workspace" ? undefined : next;
  return <main className="login-scene">
    <AuthThemeToggle />
    <div className="login-stage">
      <span className="login-decor decor-question" aria-hidden="true">?</span>
      <span className="login-decor decor-right" aria-hidden="true">?</span>
      <span className="login-decor decor-ring" aria-hidden="true" />
      <span className="login-decor decor-waves" aria-hidden="true"><svg viewBox="0 0 142 68" fill="none"><path d="M8 19c22-17 34 16 58 0s34-2 45 1 16 0 23-4M16 48c22-17 34 16 58 0s34-2 45 1 16 0 23-4" stroke="currentColor" strokeWidth="14" strokeLinecap="round" /></svg></span>
      <section className="login-card" aria-labelledby="login-title">
        <Link href="/" className="login-brand"><BrandLogo onDark /></Link>
        <h1 id="login-title">Login</h1>
        <AuthForm mode="login" configured={Boolean(getSupabaseConfig())} next={inviteNext} />
        {error && <p className="login-oauth-error" role="alert">{error === "google" ? "Google sign-in is unavailable. Please use email and password." : "Sign-in link expired. Please try again."}</p>}
        <div className="login-divider">or continue with</div>
        <form action={signInWithGoogle}>{inviteNext && <input type="hidden" name="next" value={inviteNext} />}<button className="google-sign-in" type="submit" disabled={!getSupabaseConfig()}><span className="google-mark" aria-hidden="true">G</span> Google</button></form>
        <div className="login-card-footer">Don&apos;t have an account? <Link href={inviteNext ? `/register?next=${encodeURIComponent(inviteNext)}` : "/register"}>Sign up</Link></div>
      </section>
    </div>
  </main>;
}
