"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { addPosCustomer, lookupPosCustomers, type PosCustomer } from "./actions";

export function CustomerPicker({ customers, value, onChange }: { customers: PosCustomer[]; value: string; onChange: (id: string) => void }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [extra, setExtra] = useState<PosCustomer[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const merged = [...new Map([...customers, ...extra].map(customer => [customer.id, customer])).values()];
  const selected = merged.find(customer => customer.id === value);
  const term = query.trim().toLowerCase();
  const matches = merged.filter(customer => !term || `${customer.full_name} ${customer.phone ?? ""}`.toLowerCase().includes(term)).slice(0, 8);

  useEffect(() => {
    if (!open || term.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      void lookupPosCustomers(term).then(found => {
        if (current) setExtra(previous => [...new Map([...previous, ...found].map(customer => [customer.id, customer])).values()]);
      }).catch(() => { if (current) setError("Customer search failed. Try again."); });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [open, term]);

  function select(customer: PosCustomer) {
    onChange(customer.id);
    setQuery(""); setOpen(false); setAdding(false); setError("");
  }

  return <div className="pos-customer-picker" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <label>Customer (optional)<input role="combobox" aria-autocomplete="list" aria-expanded={open && !adding} aria-controls={listId}
      aria-activedescendant={open && !adding && matches[active] ? `${listId}-${active}` : undefined}
      value={open ? query : selected?.full_name ?? ""} placeholder={value && !selected ? "Saved customer selected" : "Name or 03xx phone"}
      onFocus={() => { setOpen(true); setActive(0); }} onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true); setError(""); }}
      onKeyDown={event => {
        if (event.key === "Escape") { setOpen(false); return; }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); setOpen(true);
          setActive(index => Math.max(0, Math.min(matches.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
        }
        if (event.key === "Enter" && open && matches[active]) { event.preventDefault(); select(matches[active]); }
      }} /></label>
    {value && <button type="button" className="button secondary" onClick={() => { onChange(""); setQuery(""); setOpen(false); }}>Use walk-in customer</button>}
    <ul id={listId} role="listbox" aria-label="Matching customers" hidden={!open || adding}>
      {matches.map((customer, index) => <li id={`${listId}-${index}`} key={customer.id} role="option" aria-selected={index === active}
        onPointerDown={event => event.preventDefault()} onClick={() => select(customer)}>{customer.full_name}{customer.phone && <small>{customer.phone}</small>}</li>)}
    </ul>
    {!adding && <button type="button" className="button secondary" onClick={() => { setAdding(true); setOpen(false); }}>+ Add new customer</button>}
    {adding && <form action={form => startTransition(async () => {
      setError("");
      try {
        const customer = await addPosCustomer(String(form.get("name")), String(form.get("phone")));
        if (!customer) { setError("Check the name and mobile number. That number may already be saved."); return; }
        setExtra(previous => [...previous, customer]); select(customer);
      } catch { setError("Customer could not be saved. Try again."); }
    })}>
      <label>Name<input name="name" required minLength={2} maxLength={160} defaultValue={query} /></label>
      <label>Mobile number<input name="phone" type="tel" required placeholder="03XXXXXXXXX" /></label>
      <button className="button" disabled={pending}>{pending ? "Saving…" : "Save and select"}</button>
      <button type="button" className="button secondary" onClick={() => setAdding(false)}>Cancel</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
