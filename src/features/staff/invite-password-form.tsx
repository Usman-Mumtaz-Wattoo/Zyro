"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { AcceptInvitationForm } from "./accept-form";
import { setInvitedPassword, verifyInvitedEmail } from "./setup-action";

export function InviteVerificationForm({ token, email, signInHref }: { token: string; email: string; signInHref: string }) {
  const [state, action, pending] = useActionState(verifyInvitedEmail, {});
  if (state.confirmationSent) return <div role="status" className="form-stack">
    <h2>Check your inbox</h2>
    <p>We sent a verification link to <strong>{email}</strong>. Open it in this browser to set your password.</p>
    <Link href={signInHref}>Already verified? Sign in</Link>
  </div>;
  return <form action={action} className="form-stack">
    <input type="hidden" name="token" value={token} />
    <p>Accept the invitation to receive a verification link. Once you open it, you can set your password.</p>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    <button className="button" disabled={pending}>{pending ? "Sending…" : "Accept invitation"}</button>
    <Link href={signInHref}>Already have an account? Sign in</Link>
  </form>;
}

export function InvitePasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(setInvitedPassword, {});
  return <form action={action} className="form-stack">
    <input type="hidden" name="token" value={token} />
    <label>New password<input type="password" name="password" autoComplete="new-password" required minLength={8} maxLength={128} aria-describedby="invite-password-hint" /></label>
    <p id="invite-password-hint" className="small-note">Your email is verified. Choose a password with at least 8 characters.</p>
    <label>Confirm password<input type="password" name="confirm" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    <button className="button" disabled={pending}>{pending ? "Setting up…" : "Set password and join"}</button>
  </form>;
}

export function InviteAccountSetup({ token }: { token: string }) {
  const [existing, setExisting] = useState(false);
  return <>
    {existing ? <AcceptInvitationForm token={token} /> : <InvitePasswordForm token={token} />}
    <button type="button" className="button secondary" onClick={() => setExisting(value => !value)}>
      {existing ? "Set a password instead" : "Already have a password? Join with your existing account"}
    </button>
  </>;
}
