import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { RecoveryShell } from "@/features/auth/recovery-shell";
import { ResetRequestForm } from "@/features/auth/reset-form";
import s from "@/features/auth/recovery.module.css";

export const metadata = { title: "Reset password" };

export default function ForgotPassword() {
  return <RecoveryShell step={1} headline="Locked out?" accent="Back in sync."
    lede="Recover access to your counter in a minute. We'll email a secure link so you can choose a new password.">
    <ResetRequestForm />
    <div className={s.footer}><Link href="/login"><ArrowLeft size={15} />Back to sign in</Link></div>
  </RecoveryShell>;
}
