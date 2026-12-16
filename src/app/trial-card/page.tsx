import Link from "next/link";
import { redirect } from "next/navigation";
import { CreditCard, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { AuthThemeToggle } from "@/components/auth-theme-toggle";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { trialSession, type TrialSession } from "@/features/subscriptions/trial-card";
import { checkTrialStatus } from "@/features/subscriptions/trial-card-actions";
import { TrialCardForm } from "@/features/subscriptions/trial-card-form";

export const metadata = { title: "Verify your card · ZYRO", robots: { index: false, follow: false } };
export default async function TrialCardPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const workspace = await requireWorkspace();
  if (workspace.role !== "OWNER") redirect("/workspace");
  const eligibility = await workspace.client.rpc("tenant_trial_eligibility", { p_org: workspace.organizationId });
  if (!eligibility.error && !eligibility.data?.eligible) redirect("/workspace/billing");
  let session: TrialSession | null = null, unavailable = Boolean(eligibility.error);
  try { session = await trialSession(workspace); } catch { unavailable = true; }
  const { result } = await searchParams;
  return <main className="auth-page"><AuthThemeToggle /><section className="setup-card">
    <BrandLogo /><p className="eyebrow">STEP 2 · CARD VERIFICATION</p><h1>Start your {eligibility.data?.days ?? ""}-day free trial</h1>
    <p className="muted">Verify a card with Safepay to unlock your ZYRO workspace. Your trial begins once your card is confirmed.</p>
    <div className="notice"><CreditCard size={20} aria-hidden="true" /><strong> Amount today: Rs. 0</strong><p>Safepay securely saves your card. ZYRO never receives your card number or CVV.</p><p><ShieldCheck size={16} aria-hidden="true" /> No charge today. No automatic renewal.</p></div>
    {result === "cancelled" && <p role="status">Verification was cancelled. Resume or try again to start your trial.</p>}
    {result === "pending" && <p role="status">Safepay has not confirmed your saved card yet. Check verification again shortly.</p>}
    {result === "failed" && <p role="alert">Card verification could not be confirmed. Please try again.</p>}
    {unavailable ? <p role="alert">Card verification is temporarily unavailable. Please try again later.</p> : <TrialCardForm hasCustomer={Boolean(session)} pendingSession={Boolean(session?.tracker)} restart={result === "failed" || result === "cancelled"} />}
    {session?.tracker && <form action={checkTrialStatus}><button className="button secondary" type="submit">Check verification status</button></form>}
    <p className="muted">Safepay sandbox · use a test card only.</p><Link href="/workspace/billing">Back to billing</Link>
  </section></main>;
}
