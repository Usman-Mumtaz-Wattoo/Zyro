"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Boxes, Check, ChevronDown, MapPin, Minus, Plus, Receipt, RotateCcw, Search, ShoppingBag, Users } from "lucide-react";
import { branches, products } from "../_landing/data";
import styles from "./tour.module.css";

const money = (n: number) => `Rs ${n.toLocaleString("en-US")}`;
const trialPrompts: Record<string, string> = {
  pos: "Start a faster checkout",
  inventory: "Get a clearer view of stock",
  sales: "Keep every sale in sight",
  analytics: "See the numbers that matter",
  branches: "Connect every branch",
  team: "Bring your team together",
  operations: "Start your free trial",
};
const demoProducts = products.slice(0, 5);

function Scene({ id, number, label, title, description, children }: { id: string; number: string; label: string; title: string; description: string; children: React.ReactNode }) {
  return <section className={styles.scene} id={id} data-tour-scene aria-labelledby={`${id}-title`}><div className={styles.sceneBackdrop} aria-hidden="true"/><div className={styles.sceneContent}><div className={styles.sceneCopy}><span className={styles.eyebrow}>{number} / {label}</span><h2 id={`${id}-title`}>{title}</h2><p>{description}</p><a className={styles.nextScene} href="#start-trial">{trialPrompts[id]} <ArrowRight size={16}/></a></div><div className={styles.sceneDisplay}>{children}</div></div></section>;
}

export function TourExperience() {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [discount, setDiscount] = useState(false);
  const [payment, setPayment] = useState<"Cash" | "Card">("Cash");
  const [paid, setPaid] = useState(false);
  const [touched, setTouched] = useState(false);
  const [stockCategory, setStockCategory] = useState("All");
  const [received, setReceived] = useState(false);
  const [saleFilter, setSaleFilter] = useState("All");
  const [selectedSale, setSelectedSale] = useState(0);
  const [period, setPeriod] = useState("Today");
  const [branch, setBranch] = useState(0);
  const [role, setRole] = useState("Owner");
  const [operation, setOperation] = useState("Customers");
  const [scrollStep, setScrollStep] = useState(0);

  useEffect(() => {
    const scenes = document.querySelectorAll<HTMLElement>("[data-tour-scene]");
    const nav = document.querySelectorAll<HTMLAnchorElement>("[data-tour-link]");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => { if (entry.isIntersecting) entry.target.setAttribute("data-visible", "true"); });
      const active = [...scenes].find(s => { const r = s.getBoundingClientRect(); return r.top <= innerHeight * .52 && r.bottom > innerHeight * .52; });
      nav.forEach(a => { if (a.dataset.tourLink === active?.id) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
    }, { rootMargin: "-35% 0px -35% 0px", threshold: 0 });
    scenes.forEach(s => observer.observe(s));
    let raf = 0;
    const onScroll = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0;
      const pos = document.getElementById("pos"); if (!pos) return;
      const r = pos.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0 && !reduced.matches) setScrollStep(Math.min(4, Math.max(0, Math.floor((innerHeight * .65 - r.top) / Math.max(1, r.height) * 6))));
      const active = [...scenes].find(s => { const rect = s.getBoundingClientRect(); return rect.top <= innerHeight * .52 && rect.bottom > innerHeight * .52; });
      nav.forEach(a => { if (a.dataset.tourLink === active?.id) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
    }); };
    window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
    return () => { observer.disconnect(); window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);

  const guided = !touched && !paid;
  const quantities = guided ? { beans: scrollStep >= 1 ? 1 : 0, tee: scrollStep >= 2 ? 1 : 0, tea: scrollStep >= 3 ? 2 : 0 } : cart;
  const subtotal = demoProducts.reduce((sum, p) => sum + p.price * (quantities[p.id] ?? 0), 0);
  const saved = discount ? Math.round(subtotal * .05) : 0;
  // A sample 10% tax rate is used for this fictional basket; configured business tax rates vary.
  const tax = Math.round((subtotal - saved) * .1);
  const total = subtotal - saved + tax;
  function change(id: string, delta: number) { setTouched(true); setPaid(false); setCart(current => ({ ...(touched ? current : quantities), [id]: Math.max(0, (touched ? current[id] ?? 0 : quantities[id as keyof typeof quantities] ?? 0) + delta) })); }
  function reset() { setTouched(true); setPaid(false); setCart({}); setDiscount(false); setQuery(""); }
  const stock = [
    { name: "Arabica Beans 1kg", category: "Food", count: 22, movement: "−2 sold" },
    { name: "Cotton Tee M", category: "Apparel", count: 17, movement: "−1 sold" },
    { name: "Green Tea Box", category: "Food", count: received ? 30 : 6, movement: received ? "+24 received" : "−3 sold" },
    { name: "Basmati Rice 5kg", category: "Food", count: 40, movement: "No change" },
    { name: "Notebook A5", category: "Stationery", count: 31, movement: "No change" },
  ];
  const sales = [
    { ref: "INV-2043", type: "Sale", method: "Cash", amount: 6930, detail: "2 × Arabica Beans · 1 × Cotton Tee · 3 × Green Tea" },
    { ref: "INV-2042", type: "Sale", method: "Card", amount: 1320, detail: "1 × Basmati Rice 5kg" },
    { ref: "INV-2041", type: "Refund", method: "Cash", amount: -350, detail: "1 × Notebook A5 · returned to stock" },
  ];
  const visibleSales = sales.filter(s => saleFilter === "All" || s.type === saleFilter);
  const chosenSale = sales[selectedSale];
  const charts = period === "Today" ? [22,31,42,38,62,56,72,65,82,70,95,88] : [36,54,41,68,63,77,85];
  const roles: Record<string, { scope: string; access: string[] }> = {
    Owner: { scope: "All business branches", access: ["Sales & receipts", "Inventory & purchasing", "Reports", "Team access", "Business settings"] },
    Manager: { scope: "Assigned branch", access: ["Sales & receipts", "Inventory & purchasing", "Branch reports", "Assigned team"] },
    Cashier: { scope: "Assigned branch", access: ["Point of sale", "Sales & receipts"] },
  };
  const operations: Record<string, { title: string; text: string; rows: string[] }> = {
    Customers: { title: "Know who shops with you", text: "Find customer profiles and their purchase history.", rows: ["Customer directory", "Purchase history", "Customer details"] },
    Suppliers: { title: "Keep your sources in view", text: "Keep supplier records alongside the products you buy.", rows: ["Supplier directory", "Contact details", "Purchasing links"] },
    Purchasing: { title: "Bring stock in with clarity", text: "Create purchase orders and receive deliveries into stock.", rows: ["Purchase orders", "Receiving", "Stock movements"] },
    Reporting: { title: "See the story behind sales", text: "Review sales and performance with business reports.", rows: ["Sales reports", "Transaction trends", "Branch overview"] },
  };

  return <>
    <Scene id="pos" number="01" label="POINT OF SALE" title="A transaction, brought to life." description="Search the catalog, add products, update quantities, apply a sample discount and choose a payment method. Scroll to watch a guided basket form, or take over the till yourself.">
      <div className={styles.device}><div className={styles.deviceTop}><span className={styles.dots}>● ● ●</span><strong>Counter 01 / Point of sale</strong><span className={styles.live}>SAMPLE MODE</span></div><div className={styles.posBody}><div className={styles.catalog}><label className={styles.search}><Search size={16}/><span className={styles.srOnly}>Search sample products</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search products..." /></label><div className={styles.productGrid}>{demoProducts.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())).map(p=><button key={p.id} type="button" onClick={()=>change(p.id,1)} className={styles.productCard} title={`Add ${p.name} to cart`}><p.Icon size={24}/><strong>{p.name}</strong><small>{money(p.price)}</small><span className={styles.addIcon}><Plus size={14}/></span></button>)}</div>{!demoProducts.some(p=>p.name.toLowerCase().includes(query.toLowerCase())) && <p className={styles.empty}>No matching sample products.</p>}</div><div className={styles.cart}><div className={styles.cartHead}><strong>Current sale</strong><button type="button" onClick={reset} aria-label="Clear sample sale"><RotateCcw size={16}/></button></div><div className={styles.cartLines}>{demoProducts.filter(p=>quantities[p.id]).map(p=><div className={styles.cartLine} key={p.id}><span>{p.name}<small>{money(p.price)} each</small></span><div className={styles.quantity}><button type="button" aria-label={`Remove one ${p.name}`} onClick={()=>change(p.id,-1)}><Minus size={13}/></button><b>{quantities[p.id]}</b><button type="button" aria-label={`Add one ${p.name}`} onClick={()=>change(p.id,1)}><Plus size={13}/></button></div></div>)}{subtotal === 0 && <div className={styles.empty}><ShoppingBag size={24}/> Select a product to begin.</div>}</div><button type="button" aria-pressed={discount} className={styles.discount} onClick={()=>{setTouched(true); setCart(quantities); setPaid(false); setDiscount(v=>!v);}}>Sample discount · 5% <span>{discount ? "Applied ✓" : "Apply +"}</span></button><dl className={styles.totals}><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Discount</dt><dd>−{money(saved)}</dd></div><div><dt>Sample tax · 10%</dt><dd>{money(tax)}</dd></div><div className={styles.grand}><dt>Total</dt><dd>{money(total)}</dd></div></dl><div className={styles.payment} role="group" aria-label="Sample payment method">{(["Cash","Card"] as const).map(m=><button key={m} type="button" aria-pressed={payment===m} onClick={()=>{setPayment(m);setPaid(false);}}>{m}</button>)}</div><button className={styles.charge} type="button" disabled={!subtotal} onClick={()=>{setTouched(true);setCart(quantities);setPaid(true);}}>{paid ? <><Check size={17}/> Sale complete</> : `Complete ${payment} Sale · ${money(total)}`}</button></div></div></div>
      {paid && <div className={styles.receipt} role="status"><strong>ZYRO</strong><span>Sample receipt · INV-TOUR</span><hr/><span>{demoProducts.filter(p=>quantities[p.id]).map(p=>`${quantities[p.id]} × ${p.name}`).join(" · ")}</span><span>Discount −{money(saved)} · Tax {money(tax)}</span><b>Total paid {money(total)} / {payment}</b><small>Demo only. No real transaction was created.</small></div>}
    </Scene>
    <Scene id="inventory" number="02" label="INVENTORY MANAGEMENT" title="The shelf count always tells a story." description="Sales move stock. Deliveries bring it back. Filter the sample catalog, spot low stock and receive a simulated shipment to see the movement recorded.">
      <div className={styles.device}><div className={styles.deviceTop}><strong>Inventory / Main Store</strong><span className={styles.live}>SAMPLE DATA</span></div><div className={styles.toolbar} role="group" aria-label="Filter inventory categories">{["All","Food","Apparel","Stationery"].map(c=><button type="button" key={c} aria-pressed={stockCategory===c} onClick={()=>setStockCategory(c)}>{c}</button>)}</div><div className={styles.inventoryRows}>{stock.filter(p=>stockCategory==="All"||p.category===stockCategory).map(p=><div className={styles.inventoryRow} key={p.name}><div className={styles.stockIcon}><Boxes size={17}/></div><div><strong>{p.name}</strong><small>{p.category} · {p.movement}</small></div><div className={styles.stockLevel}><b className={p.count<10?styles.low:""}>{p.count} units</b><span className={styles.stockTrack}><i style={{width:`${Math.min(100,p.count/40*100)}%`}}/></span></div></div>)}</div><div className={styles.panelFoot}><span>{received ? "Delivery received · Green Tea Box +24" : "Low stock alert · Green Tea Box"}</span><button type="button" onClick={()=>setReceived(v=>!v)}>{received ? "Undo sample delivery" : "Receive sample delivery"} <ArrowRight size={14}/></button></div></div>
    </Scene>
    <Scene id="sales" number="03" label="SALES & TRANSACTIONS" title="Every transaction has a trail." description="Review completed sales, inspect receipt details and see a sample refund in the same transaction history. Select a row to explore its record.">
      <div className={styles.device}><div className={styles.deviceTop}><strong>Sales history</strong><span className={styles.live}>SAMPLE RECORDS</span></div><div className={styles.toolbar} role="group" aria-label="Filter transactions">{["All","Sale","Refund"].map(c=><button type="button" key={c} aria-pressed={saleFilter===c} onClick={()=>setSaleFilter(c)}>{c === "All" ? "All transactions" : `${c}s`}</button>)}</div><div className={styles.salesRows}>{visibleSales.map(s=><button type="button" className={styles.salesRow} key={s.ref} aria-pressed={chosenSale.ref===s.ref} onClick={()=>setSelectedSale(sales.indexOf(s))}><span className={styles.saleIcon}>{s.type==="Refund"?<RotateCcw size={17}/>:<Receipt size={17}/>}</span><span><strong>{s.ref}</strong><small>{s.type} · {s.method} · Main Store</small></span><b>{s.amount<0?"−":""}{money(Math.abs(s.amount))}</b><ChevronDown size={15}/></button>)}</div><div className={styles.detail}><span className={styles.eyebrow}>TRANSACTION DETAILS / {chosenSale.ref}</span><p>{chosenSale.detail}</p><div><span>{chosenSale.type === "Refund" ? "Refund recorded" : "Payment complete"}</span><b>{chosenSale.method} · {money(Math.abs(chosenSale.amount))}</b></div></div></div>
    </Scene>
    <Scene id="analytics" number="04" label="BUSINESS ANALYTICS" title="Turn movement into perspective." description="Follow revenue, transactions and performance in one view. Switch the reporting period to see the sample chart respond.">
      <div className={styles.device}><div className={styles.deviceTop}><strong>Performance overview</strong><div className={styles.toolbar} role="group" aria-label="Chart period">{["Today","This week"].map(p=><button type="button" aria-pressed={period===p} onClick={()=>setPeriod(p)} key={p}>{p}</button>)}</div></div><div className={styles.metricGrid}><div><small>Revenue</small><strong>{period==="Today"?"Rs 482,300":"Rs 2,845,900"}</strong><span>↗ 18.4% vs previous period</span></div><div><small>Transactions</small><strong>{period==="Today"?"128":"846"}</strong><span>Across all branches</span></div><div><small>Gross profit</small><strong>{period==="Today"?"Rs 126,400":"Rs 741,200"}</strong><span>Sample business data</span></div></div><div className={styles.chart}><div className={styles.chartHeader}><strong>Revenue performance</strong><span>{period}</span></div><div className={styles.chartBars} role="img" aria-label={`Sample revenue trend for ${period}`}>{charts.map((h,i)=><div key={`${period}-${i}`} title={`Period ${i+1}: ${h}% of chart scale`}><i style={{height:`${h}%`}}/><small>{period==="Today"?`${i+9}:00`:["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][i]}</small></div>)}</div></div></div>
    </Scene>
    <Scene id="branches" number="05" label="MULTI-BRANCH" title="Every location. One clear picture." description="Your branches keep their own counters and stock visibility while the owner sees the business as a whole. Choose a location to compare sample performance.">
      <div className={styles.branchLayout}><div className={styles.branchMap}><div className={styles.mapCenter}>ZYRO<small>ONE PLATFORM</small></div>{branches.map((b,i)=><button key={b.id} type="button" className={styles.mapNode} style={{left:`${b.x}%`,top:`${b.y}%`}} aria-pressed={branch===i} onClick={()=>setBranch(i)} aria-label={`View ${b.name}`}><MapPin size={17}/></button>)}</div><div className={styles.branchDetails}><span className={styles.eyebrow}>BRANCH / {String(branch+1).padStart(2,"0")}</span><h3>{branches[branch].name}</h3><p>{branches[branch].note}</p><dl><div><dt>Sales today</dt><dd>{money(branches[branch].sales)}</dd></div><div><dt>Team on shift</dt><dd>{branches[branch].staff}</dd></div><div><dt>Inventory</dt><dd>Visible by branch</dd></div></dl><span className={styles.branchHint}>Select another location on the map</span></div></div>
    </Scene>
    <Scene id="team" number="06" label="TEAM & PERMISSIONS" title="The right access, in the right place." description="Owners, managers and cashiers work from the same platform with different permissions. Switch roles to preview what each team member can see.">
      <div className={styles.device}><div className={styles.deviceTop}><strong>Team access / Role preview</strong><span className={styles.live}>SAMPLE TEAM</span></div><div className={styles.roleTabs} role="group" aria-label="Preview team role">{Object.keys(roles).map(r=><button type="button" key={r} aria-pressed={role===r} onClick={()=>setRole(r)}>{r}</button>)}</div><div className={styles.rolePanel}><div className={styles.roleAvatar}><Users size={30}/></div><div><span className={styles.eyebrow}>{role.toUpperCase()} ACCESS</span><h3>{roles[role].scope}</h3><p>{role==="Owner"?"Manage the whole business.":role==="Manager"?"Manage operations at an assigned branch.":"Serve customers at an assigned counter."}</p></div></div><div className={styles.permissionGrid}>{roles[role].access.map(a=><span key={a}><Check size={15}/>{a}</span>)}</div></div>
    </Scene>
    <Scene id="operations" number="07" label="BUSINESS MANAGEMENT" title="All the other moving parts, connected." description="Discover the practical tools around each transaction: customers, suppliers, purchasing and reporting. Pick a capability to see how it fits your day.">
      <div className={styles.operations}><div className={styles.operationTabs} role="group" aria-label="Explore operations">{Object.keys(operations).map(o=><button type="button" key={o} aria-pressed={operation===o} onClick={()=>setOperation(o)}>{o}<ArrowRight size={15}/></button>)}</div><div className={styles.operationDetail}><span className={styles.eyebrow}>ZYRO / {operation.toUpperCase()}</span><h3>{operations[operation].title}</h3><p>{operations[operation].text}</p>{operations[operation].rows.map((row,i)=><div className={styles.operationRow} key={row}><span>0{i+1}</span>{row}<Check size={16}/></div>)}</div></div>
    </Scene>
  </>;
}
