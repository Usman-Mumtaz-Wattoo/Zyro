"use client";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { completeSale, lookupPosCustomers, lookupPosProducts, type CheckoutState, type PosCustomer, type PosProduct } from "./actions";
import { calculateInvoice, formatMoney, parseMoney } from "@/lib/money/calculate";

type Product = PosProduct;
type Branch = { id: string; name: string };
type Customer = PosCustomer;
type CartLine = { productId: string; quantity: number };
type TaxSnapshot = { cash_basis_points: number; card_basis_points: number; invoice_charge_minor: number; fbr_enabled: boolean; pra_enabled: boolean; pra_basis_points: number };
type Category = { id: string; name: string };
type CheckoutProps = { products: Product[]; branches: Branch[]; customers: Customer[]; tax: TaxSnapshot; categories?: Category[] };
type HeldCart = { id: string; at: string; branchId: string; lines: CartLine[]; discount: string; customerId: string };
const HELD_KEY = "zyro-held-carts-v1";
function readHeld(): HeldCart[] { try { const v = JSON.parse(localStorage.getItem(HELD_KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
function writeHeld(list: HeldCart[]) { try { localStorage.setItem(HELD_KEY, JSON.stringify(list.slice(0, 20))); } catch { /* storage unavailable */ } }

function enteredMoney(value: string, optional = false): bigint | null {
  if (optional && value === "") return 0n;
  try { return parseMoney(value); } catch { return null; }
}
function lineAmount(priceMinor: number, quantity: number): string {
  try { return formatMoney(BigInt(priceMinor) * BigInt(quantity)); }
  catch { return "Amount too large"; }
}

export function Checkout(props: CheckoutProps) {
  const [session, setSession] = useState(0);
  return <CheckoutSession key={session} {...props} onNext={() => setSession(current => current + 1)} />;
}

function CheckoutSession({ products, branches, customers, tax, categories = [], onNext }: CheckoutProps & { onNext: () => void }) {
  const [state, action, pending] = useActionState<CheckoutState, FormData>(completeSale, {});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [fetched, setFetched] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchStatus, setSearchStatus] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [fetchedCustomers, setFetchedCustomers] = useState<Customer[]>([]);
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const [customerSearchStatus, setCustomerSearchStatus] = useState("");
  const [method, setMethod] = useState<"cash" | "card">("cash");
  const [cash, setCash] = useState("");
  const [discount, setDiscount] = useState("");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [customerId, setCustomerId] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const [category, setCategory] = useState("");
  const [heldList, setHeldList] = useState<HeldCart[] | null>(null);
  const [heldNote, setHeldNote] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "F2") { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      if (event.key === "F9") { event.preventDefault(); const button = formRef.current?.querySelector("button"); if (button && !button.disabled) formRef.current?.requestSubmit(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const discountMinor = enteredMoney(discount, true);
  const catalog = useMemo(() => {
    const unique = new Map<string, Product>();
    for (const product of fetched) unique.set(product.id, product);
    for (const product of products) if (!unique.has(product.id)) unique.set(product.id, product);
    return [...unique.values()];
  }, [fetched, products]);
  const customerOptions = useMemo(() => {
    const unique = new Map<string, Customer>();
    for (const customer of fetchedCustomers) unique.set(customer.id, customer);
    for (const customer of customers) if (!unique.has(customer.id)) unique.set(customer.id, customer);
    return [...unique.values()];
  }, [fetchedCustomers, customers]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter(product => (!category || product.category_id === category) && (!q || product.name.toLowerCase().includes(q) || product.sku.toLowerCase() === q || product.barcode?.toLowerCase() === q || product.category_id === q)).slice(0, 100);
  }, [catalog, query, category]);
  const invoice = useMemo(() => {
    if (!cart.length || discountMinor === null) return null;
    try {
      return calculateInvoice(cart.map(line => { const product = catalog.find(item => item.id === line.productId)!; return { unitPrice: BigInt(product.selling_price_minor), quantity: BigInt(line.quantity), taxClassification: product.tax_classification }; }), method, discountMinor, {
        cashBasisPoints: BigInt(tax.cash_basis_points), cardBasisPoints: BigInt(tax.card_basis_points), invoiceCharge: BigInt(tax.invoice_charge_minor),
        fbrEnabled: tax.fbr_enabled, praEnabled: tax.pra_enabled, praBasisPoints: BigInt(tax.pra_basis_points),
      });
    } catch { return null; }
  }, [cart, catalog, method, discountMinor, tax.cash_basis_points, tax.card_basis_points, tax.invoice_charge_minor, tax.fbr_enabled, tax.pra_enabled, tax.pra_basis_points]);
  const received = cash === "" && invoice
    ? `${invoice.total / 100n}.${String(invoice.total % 100n).padStart(2, "0")}`
    : cash;
  const cashMinor = enteredMoney(received);
  const change = invoice && method === "cash" && cashMinor !== null && cashMinor >= invoice.total ? cashMinor - invoice.total : 0n;

  function add(productId: string) {
    setCart(current => current.some(line => line.productId === productId)
      ? current.map(line => line.productId === productId ? { ...line, quantity: Math.min(line.quantity + 1, 9999) } : line)
      : [...current, { productId, quantity: 1 }]);
  }
  function update(productId: string, quantity: number) {
    setCart(current => quantity < 1 ? current.filter(line => line.productId !== productId)
      : current.map(line => line.productId === productId ? { ...line, quantity: Math.min(quantity, 9999) } : line));
  }
  function holdCart() {
    if (!cart.length) return;
    writeHeld([{ id: crypto.randomUUID(), at: new Date().toISOString(), branchId, lines: cart, discount, customerId }, ...readHeld()]);
    setCart([]); setDiscount(""); setCustomerId(""); setHeldList(null); setHeldNote("Cart held. Open Held carts to resume it.");
  }
  function resumeCart(held: HeldCart) {
    const known = held.lines.filter(line => catalog.some(item => item.id === line.productId));
    setCart(known); setDiscount(held.discount); setCustomerId(held.customerId);
    writeHeld(readHeld().filter(h => h.id !== held.id)); setHeldList(null);
    setHeldNote(known.length < held.lines.length ? "Some products are no longer available and were skipped." : "Held cart resumed.");
  }
  function discardHeld(id: string) { const rest = readHeld().filter(h => h.id !== id); writeHeld(rest); setHeldList(rest.filter(h => h.branchId === branchId)); }
  async function searchAll(autoAddExact: boolean) {
    const term = query.trim();
    if (!term || searching) return;
    setSearching(true); setSearchStatus("");
    try {
      const found = await lookupPosProducts(term);
      setFetched(current => {
        const unique = new Map([...found, ...current].map(product => [product.id, product]));
        return [...unique.values()];
      });
      const exact = found.find(product => product.sku.toLowerCase() === term.toLowerCase() || product.barcode?.toLowerCase() === term.toLowerCase());
      if (autoAddExact && exact) { add(exact.id); setQuery(""); }
      else setSearchStatus(found.length ? `Found ${found.length} matching product${found.length === 1 ? "" : "s"}.` : "No products match this search.");
    } catch { setSearchStatus("Catalog search failed. Try again."); }
    finally { setSearching(false); }
  }

  async function searchCustomers() {
    const term = customerQuery.trim();
    if (!term || searchingCustomers) return;
    setSearchingCustomers(true);
    setCustomerSearchStatus("");
    try {
      const found = await lookupPosCustomers(term);
      setFetchedCustomers(current => [...new Map([...found, ...current].map(customer => [customer.id, customer])).values()]);
      setCustomerSearchStatus(found.length ? `Found ${found.length} matching customer${found.length === 1 ? "" : "s"}.` : "No customers match this search.");
    } catch {
      setCustomerSearchStatus("Customer search failed. Try again.");
    } finally {
      setSearchingCustomers(false);
    }
  }

  if (state.saleId) return <section className="setup-card receipt-confirmation" aria-live="polite">
    <span className="eyebrow">SALE COMPLETE</span><h2>Payment recorded.</h2>
    <p>Invoice <strong>{state.invoiceNumber}</strong></p>
    <p>Total <strong>{formatMoney(BigInt(state.totalMinor ?? "0"))}</strong></p>
    {method === "cash" && <p>Change <strong>{formatMoney(BigInt(state.changeMinor ?? "0"))}</strong></p>}
    <button className="button" onClick={onNext}>Start next sale</button>
  </section>;

  return <div className="pos-layout">
    <section className="setup-card pos-products">
      <div className="pos-title"><div><span className="eyebrow">POINT OF SALE</span><h1>New sale</h1></div><label className="branch-select">Branch<select value={branchId} onChange={event => setBranchId(event.target.value)} required>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label></div>
      <label className="search-field">Find a product<input ref={searchRef} autoFocus maxLength={80} value={query} onChange={event => { setQuery(event.target.value); setSearchStatus(""); }} onKeyDown={event => {
        if (event.key === "Escape") { setQuery(""); return; }
        if (event.key !== "Enter") return;
        event.preventDefault();
        const code = query.trim().toLowerCase();
        const match = catalog.find(product => product.sku.toLowerCase() === code || product.barcode?.toLowerCase() === code);
        if (match) { add(match.id); setQuery(""); }
        else void searchAll(true);
      }} placeholder="Search name, SKU, or scan a barcode." aria-label="Search products" /></label>
      <button className="button secondary" type="button" onClick={() => void searchAll(false)} disabled={searching || !query.trim()}>{searching ? "Searching..." : "Search entire catalog"}</button>
      {searchStatus && <p className="small-note" role="status">{searchStatus}</p>}
      {categories.length > 0 && <div className="category-chips" role="group" aria-label="Filter by category">
        <button type="button" aria-pressed={!category} onClick={() => setCategory("")}>All</button>
        {categories.map(c => <button type="button" key={c.id} aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? "" : c.id)}>{c.name}</button>)}
      </div>}
      <p className="small-note">Shortcuts: F2 search · Enter add scanned item · Esc clear · F9 charge</p>
      <div className="product-grid">{visible.map(product => <button type="button" className="product-tile" key={product.id} onClick={() => add(product.id)}><strong>{product.name}</strong><span>{product.sku}</span><b>{formatMoney(BigInt(product.selling_price_minor))}</b></button>)}</div>
      {!visible.length && <p className="empty-state">No products found in this catalog.</p>}
    </section>
    <section className="setup-card cart-panel">
      <span className="eyebrow">CURRENT ORDER</span><h2>Cart <span className="muted">({cart.reduce((count, line) => count + line.quantity, 0)})</span></h2>
      <div className="cart-tools">
        <button type="button" className="button secondary" disabled={!cart.length} onClick={holdCart}>Hold cart</button>
        <button type="button" className="button secondary" onClick={() => { setHeldList(readHeld().filter(h => h.branchId === branchId)); setHeldNote(""); }}>Held carts</button>
        <button type="button" className="button secondary" disabled={!cart.length} onClick={() => { setCart([]); setDiscount(""); }}>Clear</button>
      </div>
      {heldNote && <p className="small-note" role="status">{heldNote}</p>}
      {heldList && <div className="held-list" role="region" aria-label="Held carts">
        {heldList.length === 0 ? <p className="small-note">No held carts on this device for this branch.</p> : heldList.map(h => <div key={h.id} className="held-row">
          <span>{h.lines.reduce((n, l) => n + l.quantity, 0)} items · {new Date(h.at).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" })}</span>
          <button type="button" className="button secondary" onClick={() => resumeCart(h)}>Resume</button>
          <button type="button" className="remove-line" aria-label="Discard held cart" onClick={() => discardHeld(h.id)}>×</button></div>)}
        <p className="small-note">Held carts are saved in this browser only, not shared with other devices.</p>
      </div>}
      <div className="cart-items">{cart.map(line => { const product = catalog.find(item => item.id === line.productId)!; return <div className="cart-line" key={product.id}>
        <div className="cart-description"><strong>{product.name}</strong><span>{formatMoney(BigInt(product.selling_price_minor))} each</span></div>
        <input aria-label={`Quantity of ${product.name}`} type="number" min={1} max={9999} value={line.quantity} onChange={event => update(product.id, Number(event.target.value))} />
        <strong>{lineAmount(product.selling_price_minor, line.quantity)}</strong>
        <button type="button" className="remove-line" aria-label={`Remove ${product.name}`} onClick={() => update(product.id, 0)}>×</button>
      </div>; })}</div>
      {!cart.length && <p className="empty-state">Select products to start an order.</p>}
      <label>Discount (PKR)<input inputMode="decimal" value={discount} onChange={event => setDiscount(event.target.value)} placeholder="0.00" /></label>
      <p className="small-note">FBR: {tax.fbr_enabled ? "Enabled for goods" : "Disabled — no FBR tax charged"} · PRA: {tax.pra_enabled ? "Enabled for services" : "Disabled — no PRA tax charged"}</p>
      {discountMinor === null && <p role="alert" className="error">Enter a valid discount with at most two decimal places.</p>}
      {discountMinor !== null && cart.length > 0 && !invoice && <p role="alert" className="error">Discount exceeds the subtotal or the order total is too large.</p>}
      <div className="customer-search"><label>Find a customer<input value={customerQuery} maxLength={100} disabled={searchingCustomers} onChange={event => setCustomerQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void searchCustomers(); } }} placeholder="Search name or phone." /></label><button type="button" className="button secondary" onClick={() => void searchCustomers()} disabled={searchingCustomers || !customerQuery.trim()}>{searchingCustomers ? "Searching..." : "Search customers"}</button>{customerSearchStatus && <p className="small-note" role="status">{customerSearchStatus}</p>}</div><label>Customer (optional)<select value={customerId} onChange={event => setCustomerId(event.target.value)}><option value="">Walk-in customer</option>{customerOptions.map(customer => <option key={customer.id} value={customer.id}>{customer.full_name}{customer.phone ? ` · ${customer.phone}` : ""}</option>)}</select></label>
      <label>Payment method<select value={method} onChange={event => { setMethod(event.target.value as "cash" | "card"); setCash(""); }}><option value="cash">Cash</option><option value="card">Card</option></select></label>
      {method === "cash" && <label>Cash received (PKR, optional)<input inputMode="decimal" value={cash} onChange={event => setCash(event.target.value)} placeholder="Leave blank for exact payment" /></label>}
      {method === "cash" && cash !== "" && cashMinor === null && <p role="alert" className="error">Enter a valid cash amount with at most two decimal places.</p>}
      <div className="totals">{invoice && <>
        <div><span>Subtotal</span><strong>{formatMoney(invoice.subtotal)}</strong></div>
        <div><span>Discount</span><strong>-{formatMoney(invoice.discount)}</strong></div>
        {tax.fbr_enabled && <div><span>FBR tax on goods ({Number(invoice.basisPoints) / 100}%)</span><strong>{formatMoney(invoice.fbrTax)}</strong></div>}
        {tax.pra_enabled && <><div><span>PRA tax on services ({Number(invoice.praBasisPoints) / 100}%)</span><strong>{formatMoney(invoice.praTax)}</strong></div></>}
        {invoice.invoiceCharge > 0n && <div><span>FBR POS service fee</span><strong>{formatMoney(invoice.invoiceCharge)}</strong></div>}
        <div className="total-row"><span>Total</span><strong>{formatMoney(invoice.total)}</strong></div>
        {method === "cash" && <div><span>Change due</span><strong>{formatMoney(change)}</strong></div>}
      </>}</div>
      {state.error && <p role="alert" className="error">{state.error}</p>}
      <form ref={formRef} action={action} className="checkout-submit">
        <input type="hidden" name="branchId" value={branchId} /><input type="hidden" name="idempotencyKey" value={key} />
        <input type="hidden" name="customerId" value={customerId} /><input type="hidden" name="paymentMethod" value={method} />
        <input type="hidden" name="received" value={method === "cash" ? received : "0"} /><input type="hidden" name="discountMinor" value={discountMinor?.toString() ?? ""} />
        <input type="hidden" name="lines" value={JSON.stringify(cart)} />
        <button className="button" disabled={pending || !invoice || !branchId || (method === "cash" && (cashMinor === null || cashMinor < invoice.total))}>{pending ? "Completing sale." : `Charge ${invoice ? formatMoney(invoice.total) : "PKR 0.00"}`}</button>
      </form>
      <p className="small-note">Taxes are recalculated by the database at checkout. PRA services use the configured payment-method rate; FBR goods use the configured GST rate.</p>
    </section>
  </div>;
}



