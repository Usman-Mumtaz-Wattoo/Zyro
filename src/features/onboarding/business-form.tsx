"use client";
import { useActionState } from "react";
import { createBusiness } from "./actions";
export function BusinessForm({ plan, interval }: { plan?: string; interval?: "monthly" | "yearly" }) {
  const [state, action, pending] = useActionState(createBusiness, {});
  return <form className="form-stack" action={action}>
    {plan && <><input type="hidden" name="plan" value={plan}/><input type="hidden" name="interval" value={interval}/><p className="notice">Selected: {plan} ({interval} billing). {plan === "starter" ? "Your trial starts when your business is created." : "Paid features require a confirmed payment before activation."}</p></>}
    <label>Business name<input name="businessName" required minLength={2} maxLength={120} autoComplete="organization" /></label>
    <label>First branch name<input name="branchName" required minLength={2} maxLength={120} placeholder="Main branch" /></label>
    <p className="notice">Your business will use PKR. You will be its owner, with access to the first branch.</p>
    {state.error && <p className="error" role="alert">{state.error}</p>}
    <button className="button" disabled={pending}>{pending ? "Creating workspace…" : "Create business"}</button>
  </form>;
}
