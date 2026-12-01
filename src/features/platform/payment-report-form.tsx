"use client";
import Link from "next/link";
import { useActionState } from "react";
import { recordPaymentReport, retractPaymentReport, type ReportActionState } from "./payment-actions";
import styles from "./businesses.module.css";

const initial: ReportActionState = { error: null, success: false };
export function PaymentReportForm() {
  const [state, action, pending] = useActionState(recordPaymentReport, initial);
  return <form action={action} className={styles.reportForm}>
    <h2>Record an external payment report</h2>
    <p>Use a business with an assigned paid subscription. Enter a transaction only after checking the external receipt. This records your report; it does not verify funds, issue an invoice, or activate a subscription.</p>
    <label>Business ID<input name="organization" required placeholder="Business UUID from the Businesses page"/></label>
    <Link href="/platform-admin/businesses">Find a business</Link>
    <label>Payment method<select name="method" required defaultValue="BANK_TRANSFER"><option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option><option value="OTHER">Other externally received payment</option></select></label>
    <label>External receipt or transaction reference<input name="reference" required minLength={3} maxLength={120} placeholder="Reference from the receipt or bank statement"/></label>
    <label>Amount reported (PKR)<input name="amount" required inputMode="decimal" placeholder="e.g. 2500.00" pattern="[0-9]{1,10}(\.[0-9]{1,2})?"/></label>
    {state.error && <p role="alert">{state.error}</p>}
    {state.success && <p role="status">Report recorded. Settlement remains unverified; subscription access was not changed.</p>}
    <button className="button" disabled={pending}>{pending ? "Recording…" : "Record unverified report"}</button>
  </form>;
}

export function RetractReportForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(retractPaymentReport, initial);
  return <form action={action} className={styles.reportInline}>
    <input type="hidden" name="id" value={id}/>
    <label>Reason for retraction<input name="reason" required minLength={5} maxLength={250} placeholder="Explain the correction"/></label>
    <label className={styles.check}><input type="checkbox" name="confirm" required/> Confirm retraction</label>
    {state.error && <span role="alert">{state.error}</span>}
    {state.success && <span role="status">Retracted. Refresh to view the updated register.</span>}
    <button type="submit" className="button secondary" disabled={pending}>{pending ? "Retracting…" : "Retract report"}</button>
  </form>;
}
