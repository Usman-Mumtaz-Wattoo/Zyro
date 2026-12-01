import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { RecoveryShell } from "@/features/auth/recovery-shell";
import { RecoveryLinkMissing, UpdatePasswordForm } from "@/features/auth/reset-form";
import { InvitationBridge } from "@/features/platform/invitation-bridge";
import s from "@/features/auth/recovery.module.css";

export const metadata = { title: "Choose a new password" };

export default async function UpdatePasswordPage() {
  const client = getSupabaseConfig() ? await createClient() : null;
  const result = client ? await client.auth.getUser() : null;
  const signedIn = Boolean(result && !result.error && result.data.user);
  return <RecoveryShell step={signedIn ? 3 : 2} headline="A fresh key," accent="safely yours."
    lede="Choose a strong password for your ZYRO account. Every session stays protected by Supabase Auth.">
    <InvitationBridge />
    {signedIn ? <><UpdatePasswordForm /><div className={s.footer}><Link href="/login"><ArrowLeft size={15} />Back to sign in</Link></div></> : <RecoveryLinkMissing />}
  </RecoveryShell>;
}
