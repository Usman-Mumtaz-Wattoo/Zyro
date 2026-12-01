"use client";
import { useActionState } from "react";
import { importProducts, type ImportState } from "./import";

export function ImportForm({ branches }: { branches: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importProducts, {});
  return <>
    <form action={action} className="search-bar">
      <label>CSV file<input type="file" name="file" accept=".csv,text/csv" required /></label>
      <label>Opening stock goes to<select name="branchId" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <button className="button" disabled={pending}>{pending ? "Importing…" : "Import products"}</button>
    </form>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.rows && <>
      <p role="status">{state.created} product(s) created, {state.skipped} skipped.</p>
      {state.skipped ? <div className="table-wrap"><table><thead><tr><th>Line</th><th>SKU</th><th>Result</th></tr></thead><tbody>
        {state.rows.filter(r => r.status === "skipped").map(r => <tr key={r.line}><td>{r.line}</td><td>{r.sku || "-"}</td><td>{r.reason}</td></tr>)}
      </tbody></table></div> : null}
    </>}
  </>;
}
