"use client";

import { useActionState, useState } from "react";
import { recordKhataPayment } from "./khata-payment";

export function KhataPaymentForm({ customer, branches, balanceMinor }: { customer: string; balanceMinor: string; branches: { id: string; name: string }[] }) {
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [state, action, pending] = useActionState(async (_state: { message?: string; error?: string }, form: FormData) => {
    const result = await recordKhataPayment(form);
    if (result.error) return { error: result.error, message: "" };
    setKey(crypto.randomUUID());
    return { error: "", message: "Cash payment recorded." };
  }, { error: "", message: "" });
  const balance = BigInt(balanceMinor);
  if (balance <= 0n || !branches.length) return null;
  return <form className="form-stack" action={action}>
    <input type="hidden" name="customer" value={customer} /><input type="hidden" name="key" value={key} />
    <label>Branch<select name="branch" required>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
    <label>Cash received (PKR)<input key={key} name="amount" inputMode="decimal" defaultValue={`${balance / 100n}.${String(balance % 100n).padStart(2, "0")}`} required /></label>
    <button type="submit" className="button" disabled={pending}>{pending ? "Recording…" : "Receive Khata payment"}</button>
    {state.error && <p role="alert" className="error">{state.error}</p>}{state.message && <p role="status">{state.message}</p>}
  </form>;
}
