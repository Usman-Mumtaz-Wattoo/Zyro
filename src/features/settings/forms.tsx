"use client";
import { useActionState } from "react";
import { createBranch, setBranchActive } from "./actions";

export function BranchForm() {
  const [state, action, pending] = useActionState(createBranch, {});
  return <form action={action} className="form-stack">
    <label>New branch name<input name="name" placeholder="e.g. Gulberg Main Branch" minLength={2} maxLength={120} required /></label>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status" className="notice">{state.message}</p>}
    <button className="button" disabled={pending}>Add branch</button>
  </form>;
}

export function BranchStatusForm({ id, active }: { id: string; active: boolean }) {
  const [state, action, pending] = useActionState(setBranchActive, {});
  return <form action={action} className="branch-status">
    <input type="hidden" name="branchId" value={id} />
    <input type="hidden" name="active" value={String(!active)} />
    <label className="checkbox"><input type="checkbox" name="confirmed" required />{active ? "Archive" : "Restore"}</label>
    <button className="button secondary" disabled={pending}>{active ? "Archive" : "Restore"}</button>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status">{state.message}</p>}
  </form>;
}
