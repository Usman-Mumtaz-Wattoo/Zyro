"use client";

import { useActionState } from "react";
import { saveReceiptSettings } from "./actions";

type ReceiptSettings = { logo_url: string | null; receipt_header: string; receipt_footer: string; ntn: string; strn: string };

export function ReceiptSettingsForm({ settings }: { settings: Partial<ReceiptSettings> }) {
  const [state, action, pending] = useActionState(saveReceiptSettings, {});
  return <form action={action} className="form-stack">
    <label>Store logo URL<input name="logo_url" type="url" defaultValue={settings.logo_url ?? ""} maxLength={512} placeholder="https://example.com/logo.png" /></label>
    <label>Receipt header<textarea name="receipt_header" defaultValue={settings.receipt_header} maxLength={240} rows={2} /></label>
    <label>Receipt footer<textarea name="receipt_footer" defaultValue={settings.receipt_footer} maxLength={240} rows={2} /></label>
    <label>NTN<input name="ntn" defaultValue={settings.ntn} inputMode="numeric" maxLength={24} /></label>
    <label>STRN<input name="strn" defaultValue={settings.strn} inputMode="numeric" maxLength={24} /></label>
    <p className="muted">Currency PKR · totals calculated to the nearest paisa.</p>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status">{state.message}</p>}
    <button className="button" disabled={pending}>{pending ? "Saving…" : "Save receipt settings"}</button>
  </form>;
}
