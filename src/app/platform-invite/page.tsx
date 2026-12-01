import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { UpdatePasswordForm } from "@/features/auth/reset-form";
import { signOut } from "@/features/auth/actions";
import { InvitationBridge } from "@/features/platform/invitation-bridge";
import { ownerSession } from "@/features/platform/access";
import { isInvitedOwnerIdentity } from "@/features/platform/policy";

export const metadata = { title: "Accept platform invitation", robots: { index: false, follow: false } };

export default async function PlatformInvite({ searchParams }: { searchParams: Promise<{ updated?: string; expired?: string }> }) {
  const { updated, expired } = await searchParams;
  const session = await ownerSession();
  if (session?.state === "authorized") redirect("/platform-admin");
  if (session?.state === "challenge") redirect("/platform-verification");
  const eligible = isInvitedOwnerIdentity(session?.user ?? null, process.env.ZYRO_PLATFORM_OWNER_EMAIL);
  return <main className="auth-page"><AuthThemeToggle /><section className="setup-card form-stack">
    <div className="zyro-auto"><BrandLogo /></div>
    <span className="eyebrow">PRIVATE CONTROL CENTER</span>
    <h1>Accept your invitation</h1>
    <InvitationBridge />
    {expired === "1" && <p role="alert">That email link has expired or was already used. Request a new recovery email for your existing account.</p>}
    {eligible ? <>
      <p className="muted">Your email is confirmed. Access to the Control Center also requires administrator provisioning and authenticator verification.</p>
      {updated === "1" ? <p role="status">Your password was saved. Once administrator provisioning is complete, sign in and set up your authenticator.</p> : <><p>Set a password for this existing account:</p><UpdatePasswordForm /></>}
      <p className="small-note">Already have a password? <Link href="/login">Sign in</Link>. There is no business registration step.</p>
      <form action={signOut}><button className="button secondary">Sign out</button></form>
    </> : session?.user ? <>
      <p role="alert">This signed-in account cannot accept the platform invitation.</p>
      <form action={signOut}><button className="button secondary">Sign out</button></form>
    </> : <>
      <p className="muted">Opening the invitation link will confirm your account. If the link has already been used, sign in or request a password recovery email for your existing account.</p>
      <Link className="button" href="/login">Sign in</Link><Link href="/forgot-password">Recover existing account</Link>
    </>}
  </section></main>;
}
