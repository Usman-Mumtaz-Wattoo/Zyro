"use client";

import { useActionState, useEffect, useRef } from "react";
import { openEmailedInvitation, type SetupState } from "./setup-action";

export function EmailedInvitationForm({ token, email }: { token: string; email: string }) {
  const credentials = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    if (window.location.hash) {
      credentials.current = new URLSearchParams(window.location.hash.slice(1));
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, []);
  const [state, action, pending] = useActionState(async (): Promise<SetupState> => {
    const access = credentials.current?.get("access_token");
    const refresh = credentials.current?.get("refresh_token");
    if (!access || !refresh) return { error: "Open the latest invitation email again. If the link has expired, request a new verification link below." };
    return openEmailedInvitation(token, access, refresh);
  }, {});
  return <form action={action} className="form-stack">
    <p>Continue as <strong>{email}</strong> to join your team.</p>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    <button className="button" disabled={pending}>{pending ? "Checking invitation..." : "Continue to team setup"}</button>
    {state.error && <a href={`/invite?token=${token}`}>Request a new verification link</a>}
  </form>;
}
