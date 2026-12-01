"use client";
import { useActionState, useState } from "react";
import { createInvitation } from "./actions";

export function InvitationForm({ branches, cashierOnly = false }: { cashierOnly?: boolean; branches: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createInvitation, {});
  const [copied, setCopied] = useState(false);
  return <form action={action} className="form-stack">
    <label>Recipient email<input name="email" placeholder="teammate@example.com" type="email" autoComplete="email" required maxLength={254} /></label>
    <label>Role<select name="role"><option value="CASHIER">Cashier</option>{!cashierOnly && <><option value="MANAGER">Manager</option><option value="INVENTORY_MANAGER">Inventory manager</option><option value="ACCOUNTANT">Accountant</option></>}</select></label>
    <fieldset className="branch-picker"><legend>Branch access</legend>{branches.map(b => <label key={b.id} className="checkbox"><input type="checkbox" name="branchIds" value={b.id} />{b.name}</label>)}</fieldset>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status" className="notice">{state.message}</p>}
    {state.invitePath && <div className="invite-link"><code>{state.invitePath}</code><button type="button" className="button secondary" onClick={async () => { try { await navigator.clipboard.writeText(`${window.location.origin}${state.invitePath}`); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copied" : "Copy invite link"}</button></div>}
    <button className="button" disabled={pending || !branches.length}>{pending ? "Creating..." : "Create invitation"}</button>
  </form>;
}

