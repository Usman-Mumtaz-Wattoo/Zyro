"use client";
import { useState } from "react";
import { average, localTime, money, type Bucket, type Period } from "./model";
import styles from "./analytics.module.css";

export function RevenueChart({ series, period }: { series: Bucket[]; period: Period }) {
  const [focus, setFocus] = useState<number | null>(null);
  const selected = Math.min(focus ?? series.length-1,series.length-1);
  const point = series[selected];
  if (!point) return null;
  const values = series.map(b => Number(b.net)/100);
  const low = Math.min(0,...values), high = Math.max(0,...values);
  const y = (n:number) => 136 - (n-low)/(high-low || 1)*116;
  const x = (i:number) => series.length === 1 ? 300 : 6+i/(series.length-1)*588;
  const path = values.map((v,i)=>(i?"L":"M")+x(i)+" "+y(v)).join(" ");
  const label = (time:string) => localTime(time,period==="today"?{hour:"2-digit",minute:"2-digit"}:period==="year"?{month:"short",year:"numeric"}:{day:"numeric",month:"short"});
  return <div className={styles.graph}>
    <div className={styles.readout} aria-live="off"><strong>{money(point.net)}</strong><span>{label(point.time)} · {point.orders} orders · Avg {money(average(point.gross,point.orders))}</span></div>
    <div className={styles.plot} onPointerMove={e=>{
      const box=e.currentTarget.getBoundingClientRect();
      setFocus(Math.min(series.length-1,Math.max(0,Math.round((e.clientX-box.left)/box.width*(series.length-1)))));
    }} onPointerLeave={()=>setFocus(null)}>
      <svg viewBox="0 0 600 150" preserveAspectRatio="none" role="img" aria-label="Net receipts over the selected period">
        <defs><linearGradient id="revenue-fill" x2="0" y2="1"><stop stopColor="var(--accent)" stopOpacity=".28"/><stop offset="1" stopColor="var(--accent)" stopOpacity=".03"/></linearGradient></defs>
        {[20,58,97,136].map(v=><line key={v} x1="0" x2="600" y1={v} y2={v} stroke="var(--line)" strokeDasharray="3 6"/>)}
        <path d={path+" L"+x(series.length-1)+" "+y(0)+" L"+x(0)+" "+y(0)+" Z"} fill="url(#revenue-fill)"/>
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
        <line x1={x(selected)} x2={x(selected)} y1="10" y2="140" stroke="var(--muted)" strokeDasharray="3 3"/>
        <circle cx={x(selected)} cy={y(values[selected])} r="3.5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2"/>
      </svg>
      {focus !== null && <div className={styles.tooltip} style={{left:Math.min(77,Math.max(23,x(selected)/6))+"%"}}>
        {label(point.time)}<strong>{money(point.net)}</strong>
      </div>}
      <input type="range" aria-label="Inspect revenue by time" aria-valuetext={label(point.time)+" "+money(point.net)} min="0" max={series.length-1} value={selected} onChange={e=>setFocus(Number(e.target.value))}/>
    </div>
    <div className={styles.axis}><span>{label(series[0].time)}</span><span>{label(series[series.length-1].time)}</span></div>
  </div>;
}
