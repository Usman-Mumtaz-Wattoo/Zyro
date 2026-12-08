"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { discardHeldCart, holdCart as holdCartAction, loadHeldCartProducts, lookupPosCustomers, lookupPosProducts, previewCoupon, syncOfflineSale, type CouponPreview, type HeldCart, type PosCustomer, type PosProduct, type SalePayload } from "./actions";
import { calculateInvoice, formatMoney, parseMoney } from "@/lib/money/calculate";
import { buildTenders, couponDiscount, taxMethod } from "./pricing";

type Product = PosProduct;
type Branch = { id: string; name: string };
type Customer = PosCustomer;
type CartLine = { productId: string; quantity: number; discount: string };
type TaxSnapshot = { cash_basis_points: number; card_basis_points: number; invoice_charge_minor: number; fbr_enabled: boolean; pra_enabled: boolean; pra_basis_points: number };
type Category = { id: string; name: string };
type CheckoutProps = { products: Product[]; branches: Branch[]; customers: Customer[]; tax: TaxSnapshot; categories?: Category[]; heldCarts?: HeldCart[]; exchangeRefundId?: string };
type Mode = "cash" | "card" | "split";
const OFFLINE_KEY = "zyro-offline-sales-v1";
function readQueue(): SalePayload[] { try { const v = JSON.parse(localStorage.getItem(OFFLINE_KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
function writeQueue(list: SalePayload[]): boolean {
  try { localStorage.setItem(OFFLINE_KEY, JSON.stringify(list)); return true; }
  catch { return false; }
}

function enteredMoney(value: string, optional = false): bigint | null {
  if (optional && value === "") return 0n;
  try { return parseMoney(value); } catch { return null; }
}
function lineAmount(priceMinor: number, quantity: number): string {
  try { return formatMoney(BigInt(priceMinor) * BigInt(quantity)); }
  catch { return "Amount too large"; }
}

export function Checkout({ products, branches, customers, tax, categories = [], heldCarts = [], exchangeRefundId = "" }: CheckoutProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [fetched, setFetched] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchStatus, setSearchStatus] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [fetchedCustomers, setFetchedCustomers] = useState<Customer[]>([]);
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const [customerSearchStatus, setCustomerSearchStatus] = useState("");
  const [mode, setMode] = useState<Mode>("cash");
  const [cash, setCash] = useState("");
  const [cashPortion, setCashPortion] = useState("");
  const [discount, setDiscount] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [coupon, setCoupon] = useState<CouponPreview | null>(null);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [customerId, setCustomerId] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [category, setCategory] = useState("");
  const [held, setHeld] = useState<HeldCart[]>(heldCarts);
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldId, setHeldId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [queued, setQueued] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const chargeRef = useRef<HTMLButtonElement>(null);
  const resumeAttempt = useRef(0);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "F2") { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      if (event.key === "F9") { event.preventDefault(); if (chargeRef.current && !chargeRef.current.disabled) chargeRef.current.click(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { const t = setTimeout(() => setQueued(readQueue().length), 0); return () => clearTimeout(t); }, []);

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
  const stockOf = (p: Product) => p.stock[branchId] ?? 0;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter(product => (!category || product.category_id === category) && (!q || product.name.toLowerCase().includes(q) || (product.variant_label ?? "").toLowerCase().includes(q) || product.sku.toLowerCase() === q || product.barcode?.toLowerCase() === q || product.category_id === q)).slice(0, 100);
  }, [catalog, query, category]);

  // Per-line discounts: each must be a valid amount not above the line value.
  const lineDiscounts = cart.map(line => {
    const product = catalog.find(item => item.id === line.productId);
    const d = enteredMoney(line.discount, true);
    const value = product ? BigInt(product.selling_price_minor) * BigInt(line.quantity) : 0n;
    return d !== null && d <= value ? d : null;
  });
  const lineDiscountsValid = lineDiscounts.every(d => d !== null);
  const itemDiscountMinor = lineDiscountsValid ? lineDiscounts.reduce<bigint>((sum, d) => sum + (d ?? 0n), 0n) : 0n;
  const grossMinor = cart.reduce((sum, line) => { const p = catalog.find(item => item.id === line.productId); return p ? sum + BigInt(p.selling_price_minor) * BigInt(line.quantity) : sum; }, 0n);
  const couponMinor = coupon?.valid && coupon.kind && coupon.value !== undefined
    ? couponDiscount({ kind: coupon.kind, value: coupon.value, minSubtotalMinor: coupon.minSubtotalMinor ?? 0, maxDiscountMinor: coupon.maxDiscountMinor ?? null }, grossMinor - itemDiscountMinor) : 0n;
  const totalDiscount = discountMinor === null || !lineDiscountsValid ? null : itemDiscountMinor + couponMinor + discountMinor;

  const invoice = useMemo(() => {
    if (!cart.length || totalDiscount === null) return null;
    try {
      return calculateInvoice(cart.map(line => { const product = catalog.find(item => item.id === line.productId)!; return { unitPrice: BigInt(product.selling_price_minor), quantity: BigInt(line.quantity), taxClassification: product.tax_classification }; }), taxMethod(mode), totalDiscount, {
        cashBasisPoints: BigInt(tax.cash_basis_points), cardBasisPoints: BigInt(tax.card_basis_points), invoiceCharge: BigInt(tax.invoice_charge_minor),
        fbrEnabled: tax.fbr_enabled, praEnabled: tax.pra_enabled, praBasisPoints: BigInt(tax.pra_basis_points),
      });
    } catch { return null; }
  }, [cart, catalog, mode, totalDiscount, tax.cash_basis_points, tax.card_basis_points, tax.invoice_charge_minor, tax.fbr_enabled, tax.pra_enabled, tax.pra_basis_points]);

  const portionMinor = mode === "split" ? enteredMoney(cashPortion) : null;
  const receivedMinor = cash === "" ? null : enteredMoney(cash);
  const tenders = invoice ? buildTenders(mode, invoice.total, portionMinor, receivedMinor) : null;
  const cashDue = mode === "cash" ? invoice?.total ?? 0n : mode === "split" ? portionMinor ?? 0n : 0n;
  const change = tenders && receivedMinor !== null && receivedMinor > cashDue ? receivedMinor - cashDue : 0n;
  const cashInvalid = cash !== "" && receivedMinor === null;

  function add(product: Product) {
    resumeAttempt.current++;
    const productId = product.id;
    const max = Math.min(stockOf(product), 9999);
    if (max < 1) { setNote(`${product.name} is out of stock at this branch.`); return; }
    setNote("");
    setCart(current => current.some(line => line.productId === productId)
      ? current.map(line => line.productId === productId ? { ...line, quantity: Math.min(line.quantity + 1, max) } : line)
      : [...current, { productId, quantity: 1, discount: "" }]);
  }
  function update(productId: string, quantity: number) {
    const product = catalog.find(item => item.id === productId);
    const max = product ? Math.min(stockOf(product), 9999) : 9999;
    setCart(current => quantity < 1 ? current.filter(line => line.productId !== productId)
      : current.map(line => line.productId === productId ? { ...line, quantity: Math.min(Math.floor(quantity) || 1, max) } : line));
  }
  function setLineDiscount(productId: string, value: string) { setCart(current => current.map(line => line.productId === productId ? { ...line, discount: value } : line)); }
  function reset() { resumeAttempt.current++; setCart([]); setDiscount(""); setCoupon(null); setCouponCode(""); setCash(""); setCashPortion(""); setHeldId(""); setError(""); }

  async function applyCoupon() {
    if (!couponCode.trim() || !cart.length) { setCoupon({ valid: false, message: "Add items, then enter a coupon code." }); return; }
    const base = grossMinor - itemDiscountMinor;
    setCoupon(await previewCoupon(couponCode, base.toString()));
  }
  async function holdCurrent() {
    if (!cart.length) return;
    const result = await holdCartAction(branchId, "", { lines: cart.map(l => ({ productId: l.productId, quantity: l.quantity, discount: l.discount })), discount, customerId });
    if (result.error) { setNote(result.error); return; }
    setHeld(current => [{ id: result.id!, label: null, created_at: new Date().toISOString(), branch_id: branchId, payload: { lines: cart.map(l => ({ productId: l.productId, quantity: l.quantity, discount: l.discount })), discount, customerId } }, ...current]);
    reset(); setCustomerId(""); setNote("Cart held. It is available on every device signed in as you.");
  }
  async function resumeHeld(h: HeldCart) {
    if (cart.length) { setNote("Hold or clear the current cart before resuming another one."); return; }
    const attempt = ++resumeAttempt.current;
    const missing = [...new Set(h.payload.lines.map(line => line.productId))].filter(id => !catalog.some(item => item.id === id));
    if (missing.length) {
      setNote("Loading held cart items…");
      try {
        const loaded = await loadHeldCartProducts(missing);
        if (attempt !== resumeAttempt.current) return;
        if (loaded.length !== missing.length) {
          setNote("This held cart contains products that are no longer available. The saved cart is still on your account.");
          return;
        }
        setFetched(current => [...new Map([...loaded, ...current].map(product => [product.id, product])).values()]);
      } catch {
        if (attempt === resumeAttempt.current) setNote("Unable to load the held cart. Try again.");
        return;
      }
    }
    reset();
    setCart(h.payload.lines.map(l => ({ productId: l.productId, quantity: l.quantity, discount: l.discount ?? "" })));
    setDiscount(h.payload.discount ?? ""); setCustomerId(h.payload.customerId ?? ""); setHeldId(h.id); setHeldOpen(false);
    setNote("Held cart resumed. It is removed once the sale completes.");
  }
  async function discardHeld(id: string) {
    resumeAttempt.current++;
    if (!(await discardHeldCart(id)).ok) { setNote("Unable to discard the held cart. Try again."); return; }
    setHeld(current => current.filter(h => h.id !== id));
    if (heldId === id) setHeldId("");
  }

  async function searchAll(autoAddExact: boolean) {
    const term = query.trim();
    if (!term || searching) return;
    setSearching(true); setSearchStatus("");
    try {
      const found = await lookupPosProducts(term);
      setFetched(current => [...new Map([...found, ...current].map(product => [product.id, product])).values()]);
      const exact = found.find(product => product.sku.toLowerCase() === term.toLowerCase() || product.barcode?.toLowerCase() === term.toLowerCase());
      if (autoAddExact && exact) { add(exact); setQuery(""); }
      else setSearchStatus(found.length ? `Found ${found.length} matching product${found.length === 1 ? "" : "s"}.` : "No products match this search.");
    } catch { setSearchStatus("Catalog search failed. Try again."); }
    finally { setSearching(false); }
  }
  async function searchCustomers() {
    const term = customerQuery.trim();
    if (!term || searchingCustomers) return;
    setSearchingCustomers(true); setCustomerSearchStatus("");
    try {
      const found = await lookupPosCustomers(term);
      setFetchedCustomers(current => [...new Map([...found, ...current].map(customer => [customer.id, customer])).values()]);
      setCustomerSearchStatus(found.length ? `Found ${found.length} matching customer${found.length === 1 ? "" : "s"}.` : "No customers match this search.");
    } catch { setCustomerSearchStatus("Customer search failed. Try again."); }
    finally { setSearchingCustomers(false); }
  }

  function payload(): SalePayload | null {
    if (!invoice || !tenders || discountMinor === null || !lineDiscountsValid) return null;
    return {
      branchId, idempotencyKey: key, customerId, tenders, discountMinor: discountMinor.toString(),
      lines: cart.map((line, i) => ({ productId: line.productId, quantity: line.quantity, discountMinor: (lineDiscounts[i] ?? 0n).toString() })),
      couponCode: coupon?.valid ? coupon.code : undefined, exchangeRefundId, heldCartId: heldId,
    };
  }
  function charge() {
    const p = payload();
    if (!p) return;
    setError("");
    startTransition(async () => {
      try {
        const out = await syncOfflineSale(p);
        if (out.ok) { router.push(`/workspace/sales/${out.saleId}?completed=1`); return; }
        if (out.permanent) { setError(out.error); return; }
        queueOffline(p, "The server could not be reached or did not confirm the sale.");
      } catch {
        queueOffline(p, "No connection.");
      }
    });
  }
  function queueOffline(p: SalePayload, why: string) {
    const list = readQueue();
    if (!list.some(item => item.idempotencyKey === p.idempotencyKey) && !writeQueue([...list, p])) {
      setError("Unable to save the pending sale on this device. Keep the cart open and retry when connected.");
      return;
    }
    setQueued(readQueue().length);
    reset();
    setKey(crypto.randomUUID());
    setError(`${why} The sale is saved on this device as PENDING — it is not recorded, no stock is deducted and no receipt exists until it syncs. Use “Sync pending sales” when you are back online.`);
  }
  async function syncQueue() {
    setSyncing(true); setError("");
    const done: string[] = []; let blocked = "";
    for (const p of readQueue()) {
      try {
        const out = await syncOfflineSale(p);
        if (out.ok) done.push(`${out.invoiceNumber}`);
        else if (out.permanent) { blocked = `A pending sale was rejected: ${out.error} Remove it after checking stock and prices.`; break; }
        else { blocked = "Still unable to reach the server."; break; }
        if (!writeQueue(readQueue().filter(item => item.idempotencyKey !== p.idempotencyKey))) {
        blocked = "Unable to update pending sales on this device. Retrying sync will reuse existing receipts.";
        break;
      }
      } catch { blocked = "Still offline."; break; }
    }
    setQueued(readQueue().length); setSyncing(false);
    setNote(done.length ? `Synced ${done.length} sale${done.length === 1 ? "" : "s"}: ${done.join(", ")}.` : "");
    if (blocked) setError(blocked);
    router.refresh();
  }
  function dropRejected() {
    const remaining = readQueue().slice(1);
    if (!writeQueue(remaining)) { setError("Unable to remove this pending sale from device storage."); return; }
    setQueued(remaining.length);
    setError("");
  }

  const chargeDisabled = pending || !tenders || !branchId || cashInvalid;
  return <div className="pos-layout">
    <section className="setup-card pos-products">
      <div className="pos-title"><div><span className="eyebrow">POINT OF SALE</span><h1>New sale</h1></div><label className="branch-select">Branch<select value={branchId} onChange={event => { setBranchId(event.target.value); reset(); }} required>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label></div>
      {exchangeRefundId && <p className="small-note" role="status"><strong>Exchange:</strong> the refund was already issued. This sale will be linked to it for reporting.</p>}
      {queued > 0 && <p className="small-note" role="status"><strong>{queued} pending sale{queued === 1 ? "" : "s"} on this device, not yet recorded.</strong> <button type="button" className="button secondary" disabled={syncing} onClick={() => void syncQueue()}>{syncing ? "Syncing..." : "Sync pending sales"}</button>{error.startsWith("A pending sale was rejected") && <button type="button" className="button secondary" onClick={dropRejected}>Remove first</button>}</p>}
      <label className="search-field">Find a product<input ref={searchRef} autoFocus maxLength={80} value={query} onChange={event => { setQuery(event.target.value); setSearchStatus(""); }} onKeyDown={event => {
        if (event.key === "Escape") { setQuery(""); return; }
        if (event.key !== "Enter") return;
        event.preventDefault();
        const code = query.trim().toLowerCase();
        const match = catalog.find(product => product.sku.toLowerCase() === code || product.barcode?.toLowerCase() === code);
        if (match) { add(match); setQuery(""); }
        else void searchAll(true);
      }} placeholder="Search name, SKU, or scan a barcode." aria-label="Search products" /></label>
      <button className="button secondary" type="button" onClick={() => void searchAll(false)} disabled={searching || !query.trim()}>{searching ? "Searching..." : "Search entire catalog"}</button>
      {searchStatus && <p className="small-note" role="status">{searchStatus}</p>}
      {categories.length > 0 && <div className="category-chips" role="group" aria-label="Filter by category">
        <button type="button" aria-pressed={!category} onClick={() => setCategory("")}>All</button>
        {categories.map(c => <button type="button" key={c.id} aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? "" : c.id)}>{c.name}</button>)}
      </div>}
      <p className="small-note">Shortcuts: F2 search · Enter add scanned item · Esc clear · F9 charge</p>
      <div className="product-grid">{visible.map(product => { const stock = stockOf(product); const inCart = cart.find(l => l.productId === product.id)?.quantity ?? 0; const left = stock - inCart; return <button type="button" className="product-tile" key={product.id} onClick={() => add(product)} disabled={stock < 1}>
        <strong>{product.name}</strong>{product.variant_label && <em className="tile-variant">{product.variant_label}</em>}<span>{product.sku}</span><b>{formatMoney(BigInt(product.selling_price_minor))}</b>
        <span className={`stock-badge ${stock < 1 ? "out" : left <= 5 ? "low" : ""}`}>{stock < 1 ? "Out of stock" : `${left} in stock`}</span></button>; })}</div>
      {!visible.length && <p className="empty-state">No products found in this catalog.</p>}
    </section>
    <section className="setup-card cart-panel">
      <span className="eyebrow">CURRENT ORDER</span><h2>Cart <span className="muted">({cart.reduce((count, line) => count + line.quantity, 0)})</span></h2>
      <div className="cart-tools">
        <button type="button" className="button secondary" disabled={!cart.length} onClick={() => void holdCurrent()}>Hold cart</button>
        <button type="button" className="button secondary" onClick={() => setHeldOpen(open => !open)}>Held carts ({held.filter(h => h.branch_id === branchId).length})</button>
        <button type="button" className="button secondary" disabled={!cart.length} onClick={reset}>Clear</button>
      </div>
      {note && <p className="small-note" role="status">{note}</p>}
      {heldOpen && <div className="held-list" role="region" aria-label="Held carts">
        {held.filter(h => h.branch_id === branchId).length === 0 ? <p className="small-note">No held carts for this branch.</p> : held.filter(h => h.branch_id === branchId).map(h => <div key={h.id} className="held-row">
          <span>{h.payload.lines.reduce((n, l) => n + l.quantity, 0)} items · {new Date(h.created_at).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" })}</span>
          <button type="button" className="button secondary" onClick={() => void resumeHeld(h)}>Resume</button>
          <button type="button" className="remove-line" aria-label="Discard held cart" onClick={() => void discardHeld(h.id)}>×</button></div>)}
        <p className="small-note">Held carts are saved to your account and available on any device.</p>
      </div>}
      <div className="cart-items">{cart.map((line, i) => { const product = catalog.find(item => item.id === line.productId)!; return <div className="cart-line" key={product.id}>
        <div className="cart-description"><strong>{product.name}{product.variant_label ? ` · ${product.variant_label}` : ""}</strong><span>{formatMoney(BigInt(product.selling_price_minor))} each · {stockOf(product)} available</span>
          <input className="line-discount" inputMode="decimal" aria-label={`Discount on ${product.name} (PKR)`} placeholder="Item discount" value={line.discount} onChange={event => setLineDiscount(product.id, event.target.value)} aria-invalid={lineDiscounts[i] === null} />
          {lineDiscounts[i] === null && <span role="alert" className="error">Invalid or above the line total.</span>}</div>
        <input aria-label={`Quantity of ${product.name}`} type="number" min={1} max={Math.min(stockOf(product), 9999)} value={line.quantity} onChange={event => update(product.id, Number(event.target.value))} />
        <strong>{lineAmount(product.selling_price_minor, line.quantity)}</strong>
        <button type="button" className="remove-line" aria-label={`Remove ${product.name}`} onClick={() => update(product.id, 0)}>×</button>
      </div>; })}</div>
      {!cart.length && <p className="empty-state">Select products to start an order.</p>}
      <label>Coupon code<span className="inline-field"><input value={couponCode} maxLength={30} onChange={event => { setCouponCode(event.target.value); setCoupon(null); }} placeholder="Optional" /><button type="button" className="button secondary" disabled={!couponCode.trim()} onClick={() => void applyCoupon()}>Apply</button></span></label>
      {coupon && <p role="status" className={coupon.valid ? "small-note" : "error"}>{coupon.valid ? `Coupon ${coupon.code} applied: -${formatMoney(couponMinor)}` : coupon.message}</p>}
      <label>Extra discount (PKR)<input inputMode="decimal" value={discount} onChange={event => setDiscount(event.target.value)} placeholder="0.00" /></label>
      <p className="small-note">FBR: {tax.fbr_enabled ? "Enabled for goods" : "Disabled — no FBR tax charged"} · PRA: {tax.pra_enabled ? "Enabled for services" : "Disabled — no PRA tax charged"}</p>
      {discountMinor === null && <p role="alert" className="error">Enter a valid discount with at most two decimal places.</p>}
      {totalDiscount !== null && cart.length > 0 && !invoice && <p role="alert" className="error">Discounts exceed the subtotal or the order total is too large.</p>}
      <div className="customer-search"><label>Find a customer<input value={customerQuery} maxLength={100} disabled={searchingCustomers} onChange={event => setCustomerQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void searchCustomers(); } }} placeholder="Search name or phone." /></label><button type="button" className="button secondary" onClick={() => void searchCustomers()} disabled={searchingCustomers || !customerQuery.trim()}>{searchingCustomers ? "Searching..." : "Search customers"}</button>{customerSearchStatus && <p className="small-note" role="status">{customerSearchStatus}</p>}</div><label>Customer (optional)<select value={customerId} onChange={event => setCustomerId(event.target.value)}><option value="">Walk-in customer</option>{customerOptions.map(customer => <option key={customer.id} value={customer.id}>{customer.full_name}{customer.phone ? ` · ${customer.phone}` : ""}</option>)}</select></label>
      <label>Payment<select value={mode} onChange={event => { setMode(event.target.value as Mode); setCash(""); setCashPortion(""); }}><option value="cash">Cash</option><option value="card">Card</option><option value="split">Split (cash + card)</option></select></label>
      {mode === "split" && <label>Cash portion (PKR) — the rest goes on card<input inputMode="decimal" value={cashPortion} onChange={event => setCashPortion(event.target.value)} placeholder="e.g. 500.00" /></label>}
      {mode !== "card" && <label>Cash received (PKR, optional)<input inputMode="decimal" value={cash} onChange={event => setCash(event.target.value)} placeholder="Leave blank for exact payment" /></label>}
      {cashInvalid && <p role="alert" className="error">Enter a valid cash amount with at most two decimal places.</p>}
      {mode === "split" && invoice && cashPortion !== "" && !tenders && <p role="alert" className="error">The cash portion must be above zero and below the total, and cash received must cover it.</p>}
      {mode === "cash" && invoice && receivedMinor !== null && !tenders && <p role="alert" className="error">Cash received is less than the total.</p>}
      {mode === "split" && <p className="small-note">Tax rate: any cash portion uses the cash tax rate; the card rate applies only when the whole sale is on card.</p>}
      <div className="totals">{invoice && <>
        <div><span>Subtotal</span><strong>{formatMoney(invoice.subtotal)}</strong></div>
        <div><span>Discounts</span><strong>-{formatMoney(invoice.discount)}</strong></div>
        {tax.fbr_enabled && <div><span>FBR tax on goods ({Number(invoice.basisPoints) / 100}%)</span><strong>{formatMoney(invoice.fbrTax)}</strong></div>}
        {tax.pra_enabled && <div><span>PRA tax on services ({Number(invoice.praBasisPoints) / 100}%)</span><strong>{formatMoney(invoice.praTax)}</strong></div>}
        {invoice.invoiceCharge > 0n && <div><span>FBR POS service fee</span><strong>{formatMoney(invoice.invoiceCharge)}</strong></div>}
        <div className="total-row"><span>Total</span><strong>{formatMoney(invoice.total)}</strong></div>
        {mode === "split" && tenders && <><div><span>Cash</span><strong>{formatMoney(BigInt(tenders[0].amountMinor))}</strong></div><div><span>Card</span><strong>{formatMoney(BigInt(tenders[1]?.amountMinor ?? "0"))}</strong></div></>}
        {mode !== "card" && <div><span>Change due</span><strong>{formatMoney(change)}</strong></div>}
      </>}</div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="checkout-submit">
        <button ref={chargeRef} type="button" className="button" disabled={chargeDisabled} onClick={charge}>{pending ? "Completing sale." : `Charge ${invoice ? formatMoney(invoice.total) : "PKR 0.00"}`}</button>
      </div>
      <p className="small-note">Taxes, discounts and coupons are recalculated and enforced by the database at checkout. Offline sales are only saved locally until they sync.</p>
    </section>
  </div>;
}
