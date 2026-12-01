"use client";
import { useActionState, useState } from "react";
import { processRefund } from "./refund-action";

type Line = { id: string; name: string; sold: number; remaining: number };
export function RefundForm({ saleId, branchId, lines }: { saleId: string; branchId: string; lines: Line[] }) {
  const [state, action, pending] = useActionState(processRefund, {});
  const [key] = useState(() => crypto.randomUUID());
  const [qty, setQty] = useState<Record<string, number>>({});
  if (state.refundId) return <p className="notice" role="status">Refund recorded. <button className="link-button" type="button" onClick={() => window.location.reload()}>Refresh invoice</button></p>;
  return <form className="form-stack" action={action}>
    <input type="hidden" name="branchId" value={branchId} /><input type="hidden" name="saleId" value={saleId} />
    <input type="hidden" name="key" value={key} />
    <input type="hidden" name="items" value={JSON.stringify(lines.filter(line => (qty[line.id] ?? 0) > 0).map(line => ({ saleItemId: line.id, quantity: qty[line.id] })))} />
    <div className="table-wrap"><table><thead><tr><th>Item</th><th>Sold</th><th>Available to return</th><th>Return now</th></tr></thead><tbody>
      {lines.map(line => <tr key={line.id}><td>{line.name}</td><td>{line.sold}</td><td>{line.remaining}</td><td><input aria-label={`Return quantity ${line.name}`} type="number" min={0} max={line.remaining} disabled={line.remaining === 0} value={qty[line.id] ?? 0} onChange={event => {
        const requested = Number(event.target.value);
        setQty(current => ({ ...current, [line.id]: Number.isFinite(requested) ? Math.min(line.remaining, Math.max(0, Math.trunc(requested))) : 0 }));
      }} /></td></tr>)}
    </tbody></table></div>
    <label>Refund method<select name="method"><option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option></select></label>
    <label>Reason<input name="reason" required minLength={3} maxLength={240} placeholder="Customer return, damaged item." /></label>
    <label>Returned goods<select name="restock"><option value="true">Restock returned items</option><option value="false">Do not restock</option></select></label>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    <button className="button" disabled={pending || !Object.values(qty).some(value => value > 0)}>{pending ? "Recording return..." : "Record return and refund"}</button>
    <p className="small-note">The database checks remaining quantities again when you submit. This action cannot exceed the original sale total.</p>
  </form>;
}
