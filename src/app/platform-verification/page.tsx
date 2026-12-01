import { BrandLogo } from "@/components/brand-logo";
import { signOut } from "@/features/auth/actions";
import { requireOwnerChallenge } from "@/features/platform/access";
import { VerificationForm } from "@/features/platform/verification-form";

export const metadata = { title: "Owner verification", robots: { index: false, follow: false } };
export default async function VerificationPage() {
  const { user } = await requireOwnerChallenge();
  const verified = user.factors?.filter(f=>f.status === "verified") ?? [];
  return <main className="auth-page"><section className="setup-card form-stack">
    <div className="zyro-auto"><BrandLogo/></div><h1>Verify your identity</h1>
    <p>Use an authenticator to open the private Control Center.</p>
    <VerificationForm hasVerified={verified.length > 0} factors={verified.filter(f=>f.factor_type==="totp").map(f=>({id:f.id,name:f.friendly_name || "Authenticator"}))}/>
    <form action={signOut}><button className="button secondary">Sign out</button></form>
  </section></main>;
}
