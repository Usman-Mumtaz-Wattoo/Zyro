"use client";
import { useActionState } from "react";
import { beginEnrollment, verifyOwnerCode, type VerificationState } from "./mfa-actions";

export function VerificationForm({ factors, hasVerified }: { factors: {id:string; name:string}[]; hasVerified:boolean }) {
  const [setup, enroll, enrolling] = useActionState<VerificationState,FormData>(beginEnrollment, {});
  const [result, verify, verifying] = useActionState(verifyOwnerCode, {});
  return <>
    {!hasVerified && !setup.secret && <form action={enroll}><button className="button" disabled={enrolling}>Set up authenticator</button></form>}
    {setup.secret && <p>In your authenticator, add a time-based account named ZYRO. Enter this setup key <code>{setup.secret}</code>.</p>}
    {setup.error && <p role="alert">{setup.error}</p>}
    {(factors.length > 0 || setup.factorId) && <form className="form-stack" action={verify}>
      {setup.factorId ? <input type="hidden" name="factorId" value={setup.factorId}/> : <label>Authenticator<select name="factorId">{factors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
      <label>Six-digit code<input name="code" pattern="[0-9]{6}" maxLength={6} inputMode="numeric" autoComplete="one-time-code" required /></label>
      {result.error && <p role="alert">{result.error}</p>}
      <button className="button" disabled={verifying}>Verify and continue</button>
    </form>}
    {hasVerified && !factors.length && <p>Contact the project operator to recover your authenticator.</p>}
  </>;
}
