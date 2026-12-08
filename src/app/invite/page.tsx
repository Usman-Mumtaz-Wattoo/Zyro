import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { EmailedInvitationForm } from "@/features/staff/emailed-invitation-form";
import { AcceptInvitationForm } from "@/features/staff/accept-form";
import { InvitePasswordForm, InviteVerificationForm } from "@/features/staff/invite-password-form";
import { staffInviteDetails, staffInviteToken, staffRoles } from "@/features/staff/invite-setup";
import styles from "./invite.module.css";

export const metadata = { title: "Join your ZYRO team", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Invite({ searchParams }: { searchParams: Promise<{ token?: string; verification?: string; delivery?: string }> }) {
  const params = await searchParams;
  const token = staffInviteToken.safeParse(params.token);
  let invite = null;
  let signedInEmail: string | undefined;
  let temporarilyUnavailable = false;

  if (token.success && getSupabaseConfig()) {
    try {
      const client = await createClient();
      const [details, session] = await Promise.all([
        staffInviteDetails(client, token.data),
        client.auth.getUser(),
      ]);
      invite = details;
      signedInEmail = session.data.user?.email?.toLowerCase();
    } catch {
      temporarilyUnavailable = true;
    }
  }

  const signInHref = token.success ? `/login?next=${encodeURIComponent(`/invite?token=${token.data}`)}` : "/login";
  const sameEmail = invite?.email === signedInEmail;

  return <main className={styles.screen}>
    <AuthThemeToggle />
    <section className={styles.card} aria-labelledby="invite-title">
      <header className={styles.header}>
        <BrandLogo />
        <span className={styles.security}><ShieldCheck size={15} aria-hidden="true" /> Team invitation</span>
      </header>
      {invite && token.success ? <>
        <h1 id="invite-title">Join your team</h1>
        <p className={styles.summary}>Your business owner invited you to join ZYRO. Your role and branch access are assigned when you accept.</p>
        <dl className={styles.details}>
          <div><dt>Invited email</dt><dd>{invite.email}</dd></div>
          <div><dt>Role</dt><dd>{staffRoles[invite.role]}</dd></div>
        </dl>
        {params.verification === "expired" && <p role="alert" className="error">This verification link could not be used. Open it in the browser where you accepted the invitation.</p>}
        {params.delivery === "email" ? <EmailedInvitationForm token={token.data} email={invite.email} />
          : sameEmail && invite.needs_password ? <InvitePasswordForm token={token.data} />
          : sameEmail ? <AcceptInvitationForm token={token.data} />
          : <InviteVerificationForm token={token.data} email={invite.email} signInHref={signInHref} />}
      </> : <>
        <h1 id="invite-title">Invitation unavailable</h1>
        <p className={styles.summary}>{temporarilyUnavailable
          ? "ZYRO couldn’t check this invitation. Refresh the page to try again."
          : "This link may have expired or already been used. Ask your business owner for a new invitation if you still need access."}</p>
        <Link className="button" href="/login">Sign in to ZYRO</Link>
      </>}
    </section>
  </main>;
}
