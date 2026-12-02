"use client";
import { useId, useState } from "react";
import { average, localTime, money, type Bucket, type Period } from "./model";
import styles from "./analytics.module.css";

const W = 600, H = 150;
const compact = (rupees: number) => { const a = Math.abs(rupees), s = rupees < 0 ? "−" : ""; return a >= 1e6 ? s + (a / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : a >= 1e3 ? s + (a / 1e3).toFixed(1).replace(/\.0$/, "") + "K" : s + String(Math.round(a)); };

/** Monotone cubic path (Fritsch–Carlson): smooth, but never overshoots above the highest or below the lowest real value. */
function smoothPath(pts: [number, number][]): string {
  const n = pts.length;
  if (n < 3) return pts.map(([x, y], i) => (i ? "L" : "M") + x.toFixed(2) + " " + y.toFixed(2)).join(" ");
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]), m = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / dx[i]);
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = "M" + pts[0][0].toFixed(2) + " " + pts[0][1].toFixed(2);
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += " C" + (pts[i][0] + h).toFixed(2) + " " + (pts[i][1] + t[i] * h).toFixed(2) + " " + (pts[i + 1][0] - h).toFixed(2) + " " + (pts[i + 1][1] - t[i + 1] * h).toFixed(2) + " " + pts[i + 1][0].toFixed(2) + " " + pts[i + 1][1].toFixed(2);
  }
  return d;
}

export function RevenueChart({ series, period }: { series: Bucket[]; period: Period }) {
  const gradient = useId();
  const [focus, setFocus] = useState<number | null>(null);
  if (!series.length) return null;
  const selected = Math.min(focus ?? series.length - 1, series.length - 1);
  const point = series[selected];
  const values = series.map(b => Number(b.net) / 100);
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const empty = high === 0 && low === 0;
  const span = empty ? 1 : high - low;
  const y = (n: number) => H - ((n - low) / span) * H;
  const x = (i: number) => series.length === 1 ? W / 2 : (i / (series.length - 1)) * W;
  const pts = values.map((v, i) => [x(i), y(v)] as [number, number]);
  const line = smoothPath(pts);
  const area = line + " L" + x(series.length - 1) + " " + y(0) + " L" + x(0) + " " + y(0) + " Z";
  const total = series.reduce((n, b) => n + BigInt(b.net), 0n), orders = series.reduce((n, b) => n + b.orders, 0);
  const peak = empty ? -1 : values.indexOf(high);
  const label = (time: string) => localTime(time, period === "today" ? { hour: "2-digit", minute: "2-digit" } : period === "year" ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" });
  const ticks = empty ? [0] : [high, high - span / 3, high - (2 * span) / 3, low];
  const tickLabels = empty ? ["0"] : ticks.map(compact);
  const pct = (px: number, total: number) => (px / total) * 100 + "%";
  return <div className={styles.graph}>
    <div className={styles.readout} aria-live="off">
      {focus === null
        ? <><strong>{money(total)}</strong><span>Total for the period · {orders} {orders === 1 ? "order" : "orders"}{peak >= 0 && <> · Best {label(series[peak].time)}</>}</span></>
        : <><strong>{money(point.net)}</strong><span>{label(point.time)} · {point.orders} {point.orders === 1 ? "order" : "orders"} · Avg {money(average(point.gross, point.orders))}</span></>}
    </div>
    <div className={styles.chartWrap}>
      <div className={styles.yAxis} aria-hidden="true">{tickLabels.map((t, i) => <span key={i}>{t}</span>)}</div>
      <div className={styles.plot} onPointerMove={e => {
        const box = e.currentTarget.getBoundingClientRect();
        setFocus(Math.min(series.length - 1, Math.max(0, Math.round((e.clientX - box.left) / box.width * (series.length - 1)))));
      }} onPointerLeave={() => setFocus(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={empty ? "No revenue in the selected period" : "Net receipts over the selected period"}>
          <defs><linearGradient id={gradient} x2="0" y2="1"><stop stopColor="var(--accent)" stopOpacity=".3" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
          {(empty ? [H] : ticks.map(t => y(t))).map((gy, i) => <line key={i} x1="0" x2={W} y1={gy} y2={gy} stroke="var(--line)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />)}
          {!empty && low < 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" vectorEffect="non-scaling-stroke" />}
          {!empty && <path d={area} fill={`url(#${gradient})`} />}
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.25" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
          {focus !== null && <line x1={x(selected)} x2={x(selected)} y1="0" y2={H} stroke="var(--muted)" strokeDasharray="3 3" strokeOpacity=".6" vectorEffect="non-scaling-stroke" />}
        </svg>
        {/* The marker is an HTML element so it stays a true circle while the SVG stretches to the card width. */}
        <i className={styles.dot} style={{ left: pct(x(selected), W), top: pct(y(values[selected]), H) }} data-active={focus !== null} />
        {empty && <p className={styles.chartEmpty}>No sales in this period yet</p>}
        {focus !== null && <div className={styles.tooltip} style={{ left: Math.min(86, Math.max(14, (x(selected) / W) * 100)) + "%" }}>{label(point.time)}<strong>{money(point.net)}</strong></div>}
        <input type="range" aria-label="Inspect revenue by time" aria-valuetext={label(point.time) + " " + money(point.net)} min="0" max={series.length - 1} value={selected} onChange={e => setFocus(Number(e.target.value))} onBlur={() => setFocus(null)} />
      </div>
    </div>
    <div className={styles.axisRow}><span aria-hidden="true" /><div className={styles.axis}><span>{label(series[0].time)}</span><span>{label(series[series.length - 1].time)}</span></div></div>
  </div>;
}
