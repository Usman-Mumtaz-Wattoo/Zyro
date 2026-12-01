import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { AcceptInvitationForm } from "@/features/staff/accept-form";

export const metadata = { title: "Team invitation" };

export default async function Invite({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? "";
  const valid = /^[0-9a-f]{64}$/.test(token);
  const next = `/invite?token=${token}`;
  if (valid && getSupabaseConfig()) {
    const client = await createClient();
    const { data } = await client.auth.getUser();
    if (!data.user) redirect(`/login?next=${encodeURIComponent(next)}`);
    return <main className="auth-page invite-page"><AuthThemeToggle /><section className="setup-card"><div className="zyro-auto"><BrandLogo /></div><span className="eyebrow">TEAM INVITATION</span><h1>Join your team</h1><p className="muted">Signed in as <strong>{data.user.email}</strong>. Accept only if this is the email your business owner invited. Your role and branch access will be assigned when you accept.</p><AcceptInvitationForm token={token} /><p className="small-note">Using another email? <Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in with the invited account</Link>.</p></section></main>;
  }
  return <main className="auth-page invite-page"><AuthThemeToggle /><section className="setup-card"><div className="zyro-auto"><BrandLogo /></div><h1>Invitation unavailable</h1><p className="muted">Check your invitation link or ask your business owner for a new one.</p><Link className="button" href="/login">Sign in</Link></section></main>;
}
