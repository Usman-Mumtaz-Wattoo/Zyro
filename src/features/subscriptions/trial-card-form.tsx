"use client";
import { useActionState } from "react";
import { startTrialCard } from "./trial-card-actions";

export function TrialCardForm({ hasCustomer, restart, pendingSession }: { hasCustomer: boolean; restart: boolean; pendingSession: boolean }) {
  const [state, action, pending] = useActionState(startTrialCard, {});
  return <form className="form-stack" action={action}>
    {!hasCustomer && <>
      <label>First name<input name="first_name" required maxLength={100} autoComplete="given-name" /></label>
      <label>Last name<input name="last_name" required maxLength={100} autoComplete="family-name" /></label>
      <label>Phone number<input name="phone_number" type="tel" required placeholder="+923001234567" autoComplete="tel" /></label>
    </>}
    {restart && <input type="hidden" name="restart" value="yes" />}
    <label style={{ display: "flex", alignItems: "flex-start", gap: 10 }}><input style={{ width: "auto", marginTop: 4 }} type="checkbox" name="consent" required /> <span>I agree to let Safepay securely verify and save my card for future payments. No charge or automatic renewal is authorized.</span></label>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    <button className="button" disabled={pending}>{pending ? "Connecting to Safepay…" : pendingSession && !restart ? "Resume Safepay verification" : "Continue to Safepay · Rs. 0"}</button>
  </form>;
}
