"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createInvitation } from "./actions";

export function InvitationForm({ branches, cashierOnly = false, automaticEmail = false }: {
  cashierOnly?: boolean;
  automaticEmail?: boolean;
  branches: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(createInvitation, {});
  const router = useRouter();
  useEffect(() => { if (state.message) router.refresh(); }, [router, state]);
  const [copiedPath, setCopiedPath] = useState("");
  const [copyFailedPath, setCopyFailedPath] = useState("");
  const { invitePath, recipientEmail, inviteOrigin } = state;

  function openGmail() {
    if (!invitePath || !recipientEmail) return;
    const url = new URL(invitePath, inviteOrigin ?? window.location.origin).href;
    const composeUrl = new URL("https://mail.google.com/mail/");
    composeUrl.search = new URLSearchParams({
      view: "cm",
      fs: "1",
      to: recipientEmail,
      su: "You're invited to join your team on ZYRO",
      body: [
        "You're invited to join our team on ZYRO.",
        `Accept your invitation: ${url}`,
        "Verify this email address and set a password to join. If you already use ZYRO, sign in to accept.",
        "The invitation expires in 7 days.",
      ].join("\n\n"),
    }).toString();
    window.open(composeUrl.href, "_blank", "noopener,noreferrer");
  }

  async function copyLink(path: string) {
    try {
      await navigator.clipboard.writeText(new URL(path, inviteOrigin ?? window.location.origin).href);
      setCopiedPath(path);
      setCopyFailedPath("");
    } catch {
      setCopiedPath("");
      setCopyFailedPath(path);
    }
  }

  return <form action={action} className="form-stack">
    <label>Recipient email<input name="email" placeholder="teammate@example.com" type="email" autoComplete="email" required maxLength={254} /></label>
    <label>Role<select name="role"><option value="CASHIER">Cashier</option>{!cashierOnly && <><option value="MANAGER">Manager</option><option value="INVENTORY_MANAGER">Inventory manager</option><option value="ACCOUNTANT">Accountant</option></>}</select></label>
    <fieldset className="branch-picker"><legend>Branch access</legend>{branches.map(b => <label key={b.id} className="checkbox"><input type="checkbox" name="branchIds" value={b.id} defaultChecked={!cashierOnly && branches.length === 1} />{b.name}</label>)}</fieldset>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status" className="notice">{state.message}</p>}
    {invitePath && <div className="invite-link">
      {recipientEmail && <button type="button" className="button" disabled={pending} onClick={openGmail}>Open in Gmail</button>}
      <button type="button" className="button secondary" disabled={pending} onClick={() => void copyLink(invitePath)}>{copiedPath === invitePath ? "Copied" : "Copy invite link"}</button>
      {copyFailedPath === invitePath && <p role="status">Select and copy the invitation address <a href={invitePath}>{invitePath}</a></p>}
    </div>}
    <div className="header-actions">
      {automaticEmail && <button className="button" name="delivery" value="automatic" disabled={pending || !branches.length}>{pending ? "Working..." : "Send invitation"}</button>}
      <button className={automaticEmail ? "button secondary" : "button"} name="delivery" value="draft" disabled={pending || !branches.length}>{cashierOnly ? "Create invitation link" : "Create Gmail draft"}</button>
    </div>
  </form>;
}
