"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Activity, ArrowUpRight, Banknote, Boxes, CircleDollarSign, CreditCard, PackageSearch, ReceiptText, RotateCcw, TrendingUp } from "lucide-react";
import { formatInvoiceNumber } from "@/features/sales/invoice-label";
import { average, comparison, localTime, money, periods, type Period, type Snapshot } from "./model";
import { RevenueChart } from "./revenue-chart";
import styles from "./analytics.module.css";

const zero = {gross:"0",net:"0",refunds:"0",orders:0};
const methods: Record<string,string> = {cash:"Cash",card:"Card",credit:"Credit / Khata"};
const colors = ["#2563eb","#059669","#94a3b8"];
const stamp = (date:string)=>localTime(date,{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"});

export function DashboardAnalytics({initial,scope,canSellReports,canCatalog}:{initial:Snapshot|null;scope:string;canSellReports:boolean;canCatalog:boolean}) {
  const [period,choose] = useState<Period>("today");
  const [data,setData] = useState(initial);
  const [status,setStatus] = useState<"connecting"|"live"|"paused"|"offline">(initial ? "live" : "connecting");
  const initialPeriodSelected = useRef(true);
  const refreshNow = useRef<(() => void) | null>(null);
  useEffect(()=>{
    let finished=false, working=false;
    const abort=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function refresh() {
      clearTimeout(timer);
      if (finished || working) return;
      if (document.hidden) { setStatus("paused"); return; }
      working=true;
      try {
        const response=await fetch("/workspace/analytics?period="+period,{cache:"no-store",headers:{"X-Workspace-Scope":scope},signal:AbortSignal.any([abort.signal,AbortSignal.timeout(20000)])});
        if (response.redirected || [401,403].includes(response.status)) {
          if (!finished) {setData(null); setStatus("offline");}
          return;
        }
        if (!response.ok) throw new Error("Analytics unavailable");
        const next:Snapshot=await response.json();
        if (!finished) {setData(next);setStatus(document.hidden?"paused":"live");}
      } catch {if(!finished)setStatus("offline");}
      finally {working=false;if(!finished&&!document.hidden)timer=setTimeout(refresh,30000);}
    }
    refreshNow.current = () => void refresh();
    function visibility(){if(document.hidden){clearTimeout(timer);setStatus("paused");}else void refresh();}
    document.addEventListener("visibilitychange",visibility);
    // The server already fetched this snapshot. Poll when it is due, or immediately on a filter change.
    const age = initial ? Date.now() - Date.parse(initial.asOf) : Infinity;
    if (initialPeriodSelected.current && initial?.period === period && age >= 0 && age < 30000) {
      timer = setTimeout(refresh, 30000 - age);
    } else void refresh();
    return ()=>{finished=true;refreshNow.current=null;abort.abort();clearTimeout(timer);document.removeEventListener("visibilitychange",visibility);};
  },[period,scope,initial]);
  const pending=data?.period!==period;
  const sales=data?.sales, current=sales?.current??zero, prior=sales?.previous;
  const inventory=data?.inventory;
  const sums=sales?.payments??[];
  const totalPaid=sums.reduce((v,p)=>v+BigInt(p.amount),0n);
  const segments: string[] = [];
  let collected = 0n;
  for (const [index, payment] of sums.entries()) {
    const percentage = (amount: bigint) => totalPaid ? Number(amount * 1000000n / totalPaid) / 10000 : 0;
    const start = percentage(collected);
    collected += BigInt(payment.amount);
    segments.push(colors[index % colors.length] + " " + start + "% " + percentage(collected) + "%");
  }
  const metrics=[
    {label:"Net revenue",value:money(current.net),icon:TrendingUp,delta:comparison(BigInt(current.net),prior?BigInt(prior.net):undefined)},
    {label:"Total sales",value:money(current.gross),icon:Banknote,delta:comparison(BigInt(current.gross),prior?BigInt(prior.gross):undefined)},
    {label:"Orders",value:String(current.orders),icon:ReceiptText,delta:comparison(BigInt(current.orders),prior?BigInt(prior.orders):undefined)},
    {label:"Average order",value:money(average(current.gross,current.orders)),icon:CircleDollarSign,delta:comparison(average(current.gross,current.orders),prior?average(prior.gross,prior.orders):undefined)},
    {label:"Refunds issued",value:money(current.refunds),icon:RotateCcw,delta:comparison(BigInt(current.refunds),prior?BigInt(prior.refunds):undefined)}
  ];
  return <section className={styles.analytics} aria-label="Business analytics">
    <div className={styles.toolbar}>
      {canSellReports && <div className={styles.filters} aria-label="Analytics period">{(Object.keys(periods) as Period[]).map(key=><button key={key} aria-pressed={period===key} onClick={()=>{if(key!==period){initialPeriodSelected.current=false;setStatus("connecting");choose(key);}}}>{periods[key]}</button>)}</div>}
      <span className={styles.status}><span role="status">{data ? `Last updated ${localTime(data.asOf, { hour: "2-digit", minute: "2-digit" })} PKT` : "Waiting for analytics"}</span><button type="button" className="button secondary" onClick={() => refreshNow.current?.()}>Refresh</button></span>
    </div>
    {pending ? <div className={styles.placeholder} aria-busy={status!=="offline"}>{status==="offline"?"Analytics unavailable. Retrying automatically.":"Loading analytics…"}</div> : <>
    {sales && <>
      <div className={styles.chartPanel}><div className={styles.chartHeader}><div><span>{periods[period]} · PKR</span><h2>Revenue performance</h2></div><Activity aria-hidden="true"/></div>
        <p>Finalized invoice totals, including tax, less refunds issued in this period.</p>
        {sales.current ? <RevenueChart key={period} series={sales.series} period={period}/> : <div className={styles.noSales}>No sales or refunds in this period.</div>}
      </div>
      <div className={styles.metrics}>{metrics.map(({label,value,icon:Icon,delta})=><Link prefetch={false} key={label} href="/workspace/sales"><Icon size={18}/><span>{label}</span><strong>{value}</strong><small>{delta}</small></Link>)}
      {inventory && <a href="#dashboard-stock"><PackageSearch size={18}/><span>Low-stock products</span><strong>{inventory.low}</strong><small>Current branch stock</small></a>}</div>
      <div className={styles.grid}>
        <section className={styles.card}><h2><CreditCard/>Payment methods</h2>{totalPaid>0n ? <div className={styles.payment}><div className={styles.donut} style={{background:"conic-gradient("+segments.join(", ")+")"}} aria-hidden="true"/><ul>{sums.map((p,i)=><li key={p.method}><i style={{background:colors[i%colors.length]}}/>{methods[p.method]??p.method}<strong>{money(p.amount)}</strong></li>)}</ul></div>:<p>No payments collected.</p>}<small>Payments collected before refunds.</small></section>
        <section className={styles.card}><h2><TrendingUp/>Top-selling products</h2>{sales.products.length ? <div className="table-wrap"><table><thead><tr><th>Product</th><th>Units sold</th><th>Item sales</th></tr></thead><tbody>{sales.products.map(p=><tr key={p.id}><td>{p.name}</td><td>{p.units}</td><td>{money(p.amount)}</td></tr>)}</tbody></table></div>:<p>No products sold in this period.</p>}<small>Gross line values before invoice discounts, tax and returns.</small></section>
      </div>
      <section className={styles.card}><div className={styles.heading}><h2><ReceiptText/>Recent transactions</h2><Link prefetch={false} href="/workspace/sales">Sales history <ArrowUpRight size={16}/></Link></div>
      {sales.recent.length ? <div className="table-wrap"><table><thead><tr>{["Invoice","Date and time (PKT)","Customer","Method","Total","Status"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{sales.recent.map(r=><tr key={r.id}><td><Link prefetch={false} href={"/workspace/sales/"+r.id}>{formatInvoiceNumber(r.invoice)}</Link></td><td>{stamp(r.time)}</td><td>{r.customer??"Walk-in"}</td><td>{methods[r.method]??r.method}</td><td>{money(r.amount)}</td><td>{r.status}</td></tr>)}</tbody></table></div>:<p>No transactions in this period.</p>}</section>
      <div className={styles.taxes}><span>Invoice tax and fees</span><strong>FBR {money(sales.tax.fbr)}</strong><strong>PRA {money(sales.tax.pra)}</strong><strong>POS fees / legacy charges {money(sales.tax.fee)}</strong></div>
    </>}
    {inventory && <section id="dashboard-stock" className={styles.card}><div className={styles.heading}><h2><Boxes/>Inventory overview</h2>{canCatalog&&<Link href="/workspace/catalog">Open catalog <ArrowUpRight size={16}/></Link>}</div>
      <div className={styles.stock}><span><b>{inventory.total}</b> Active stock products</span><span><b>{inventory.low}</b> At or below threshold</span><span><b>{inventory.out}</b> Out at a branch</span></div>
      <small>Each product counts once per measure across accessible active branches. Low stock includes empty shelves.</small>
      {inventory.alerts.length ? <ul className={styles.alerts}>{inventory.alerts.map(a=><li key={a.id}>{canCatalog?<Link href={"/workspace/catalog/"+a.id}>{a.name}</Link>:a.name}<span>{a.empty?"Out of stock":"Low stock"}</span></li>)}</ul>:<p>No current stock alerts.</p>}
    </section>}
    </>}
  </section>;
}
