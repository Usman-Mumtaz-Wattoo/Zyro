"use client";
import { useActionState } from "react";
import { acceptInvitation } from "./actions";

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(acceptInvitation, {});
  return <form action={action} className="form-stack">
    <input type="hidden" name="token" value={token} />
    {state.error && <p role="alert" className="error">{state.error}</p>}
    <button className="button" disabled={pending}>{pending ? "Joining..." : "Accept invitation"}</button>
  </form>;
}
