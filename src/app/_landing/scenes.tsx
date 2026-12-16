import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowRight, BarChart3, Bell, Boxes, Check, MapPin, Receipt, RefreshCw, Store, TrendingUp, Truck, Users, Wallet } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { BranchExplorer } from "./branch-explorer";
import { RoleStage } from "./role-stage";
import { cumulative, hourLabels, hourly, posTracks, products, stockRows, track } from "./data";
import styles from "./journey.module.css";

const BeanIcon = products[0].Icon;
const v = (o: Record<string, string | number>) => o as CSSProperties;
const firstValue = (keys: string) => Number(keys.split(",")[0].split(":")[1]);
const fmt = (n: number, dec = 0) => n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });

/** A number that follows the scroll position of its scene. Server markup shows the starting value. */
function Num({ keys, prefix = "", suffix = "", dec = 0, className }: { keys: string; prefix?: string; suffix?: string; dec?: number; className?: string }) {
  return <span className={className} data-track={keys} data-text data-prefix={prefix} data-suffix={suffix} data-dec={dec}>{prefix + fmt(firstValue(keys), dec) + suffix}</span>;
}

export function Actions({ configured, primary, secondary, showStatus = false }: { configured: boolean; primary: string; secondary: { label: string; href: string; jump?: boolean }; showStatus?: boolean }) {
  return <div className={styles.actions}>
    {configured ? <Link className={`zyro-border-beam ${styles.btnPrimary}`} href="/pricing/select?plan=starter&interval=monthly" prefetch={false}>{primary} <ArrowRight size={18} /></Link> : showStatus && <span className={styles.status} role="status">Workspace registration is currently unavailable.</span>}
    <Link className={`zyro-border-beam ${styles.btnGhost}`} href={secondary.href} {...(secondary.jump ? { "data-jump": "" } : {})}>{secondary.label}{secondary.jump && <ArrowRight size={18} aria-hidden="true" />}</Link>
  </div>;
}

export const railItems = [
  { id: "top", label: "Welcome" }, { id: "tour", label: "Motion" }, { id: "checkout", label: "Checkout" }, { id: "inventory", label: "Inventory" },
  { id: "reports", label: "Analytics" }, { id: "branches", label: "Branches" }, { id: "team", label: "Team" },
  { id: "workspace-gallery", label: "POS screenshots" }, { id: "pricing", label: "Plans" }, { id: "start", label: "Start" },
];

export function Rail({ showGallery }: { showGallery: boolean }) {
  return <nav className={styles.rail} data-rail aria-label="Page sections">
    {railItems.filter(item => showGallery || item.id !== "workspace-gallery").map(item => <a key={item.id} href={"#" + item.id} {...(item.id === "top" ? { "data-for": "top-scene" } : {})} data-jump><span>{item.label}</span><i /></a>)}
  </nav>;
}

/* ───────────── Hero ───────────── */
export function Hero({ configured }: { configured: boolean }) {
  return <section data-scene data-still="0" id="top-scene" className={`${styles.scene} ${styles.hero}`} style={v({ "--len": 190 })} aria-labelledby="hero-title">
    <div className={styles.stage}>
      <div className={styles.heroBackdrop} aria-hidden="true">
        <Image src="/landing/counter.webp" alt="" fill sizes="100vw" preload />
        <div className={styles.grid} /><div className={`${styles.orb} ${styles.orbA}`} /><div className={`${styles.orb} ${styles.orbB}`} />
        {Array.from({ length: 18 }, (_, i) => <i key={i} className={styles.mote} style={v({ "--x": (i * 53) % 100, "--y": (i * 37 + 11) % 100, "--s": 2 + (i % 4), "--d": (i % 7) * 0.8 })} />)}
      </div>
      <div className={styles.heroCopy}>
        <span className={styles.kicker} style={v({ "--i": 0 })}>ZYRO · Retail point of sale</span>
        <h1 id="hero-title" style={v({ "--i": 1 })}>Your business,<br /><em>in perfect motion.</em></h1>
        <p style={v({ "--i": 2 })}>Sales, stock, branches and teams in one intelligent platform. Run every counter with the calm of a single room.</p>
        <div style={v({ "--i": 3 })}><Actions configured={configured} primary="Start Free Trial" secondary={{ label: "Explore Features", href: "#tour", jump: true }} showStatus /></div>
      </div>
      <div className={styles.heroScene} aria-hidden="true">
        <div className={styles.rig}>
          <div className={styles.device}>
            <div className={styles.deviceBar}><span className={styles.dots}><i /><i /><i /></span><b>Counter 01</b><small>Live</small></div>
            <div className={styles.deviceBody}>
              <div className={styles.deviceGrid}>{products.map(p => <div key={p.id}><p.Icon size={20} /><span>{p.name.split(" ")[0]}</span><small>Rs {fmt(p.price)}</small></div>)}</div>
              <div className={styles.deviceCart}>
                <strong>Current sale</strong>
                <ul><li><span>Arabica Beans</span><b>1,800</b></li><li><span>Cotton Tee M</span><b>1,500</b></li><li><span>Green Tea ×2</span><b>800</b></li></ul>
                <div className={styles.deviceTotal}><span>Total</span><b>Rs 4,510</b></div>
                <div className={styles.devicePay}><Check size={16} /> Charge</div>
              </div>
            </div>
          </div>
          <div className={`${styles.float} ${styles.fReceipt}`}><Receipt size={18} /><div><small>Receipt · INV-2040</small><strong>Rs 4,510</strong></div><span className={styles.paid}>Paid</span></div>
          <div className={`${styles.float} ${styles.fChart}`}><small>Today</small><strong>+18.4%</strong><span className={styles.spark}>{[30, 46, 38, 64, 56, 88].map((h, i) => <i key={i} style={v({ "--h": h, "--i": i })} />)}</span></div>
          <div className={`${styles.float} ${styles.fStock}`}><Boxes size={18} /><div><small>Stock synced</small><strong>5 branches</strong></div></div>
          <div className={`${styles.float} ${styles.fProduct}`}><BeanIcon size={18} /><div><small>Arabica Beans 1kg</small><strong>22 in stock</strong></div></div>
          <div className={`${styles.float} ${styles.fAlert}`}><Bell size={16} /><span>Low stock · Green Tea Box</span></div>
        </div>
      </div>
      <a href="#tour" data-jump className={styles.cue}><ArrowDown size={16} /> Scroll to explore</a>
    </div>
  </section>;
}

/* ───────────── Scene shell ───────────── */
function Scene({ id, index, label, title, copy, len, still, full = false, children }: { id: string; index: string; label: string; title: string; copy: string; len: number; still?: number; full?: boolean; children: ReactNode }) {
  return <section data-scene id={id} {...(still !== undefined ? { "data-still": still } : {})} className={`${styles.scene} ${styles.chapter} ${full ? styles.fullScene : ""}`} style={v({ "--len": len })} aria-labelledby={id + "-title"}>
    <div className={styles.stage}>
      <div className={styles.glow} aria-hidden="true" />
      <div className={styles.copy}><span className={styles.kicker}><b>{index}</b> {label}</span><h2 id={id + "-title"}>{title}</h2><p>{copy}</p></div>
      <div className={styles.exhibit}>{children}</div>
    </div>
  </section>;
}

/* ───────────── Scene 1: a business starts moving ───────────── */
type ChipSpec = { k: "prod" | "txn" | "stock"; x: number; y: number; z: number } & ({ k: "prod"; p: number } | { k: "txn"; id: string; amt: number; how: string } | { k: "stock"; item: string; qty: number });
const chips: ChipSpec[] = [
  { k: "prod", x: 4, y: 10, z: 2, p: 0 }, { k: "txn", x: 38, y: 4, z: 3, id: "INV-2041", amt: 6930, how: "Cash" }, { k: "stock", x: 70, y: 12, z: 1, item: "Green Tea Box", qty: 24 },
  { k: "prod", x: 20, y: 32, z: 4, p: 1 }, { k: "txn", x: 58, y: 36, z: 2, id: "INV-2042", amt: 1320, how: "Card" }, { k: "prod", x: 80, y: 46, z: 3, p: 3 },
  { k: "stock", x: 2, y: 56, z: 2, item: "Arabica Beans 1kg", qty: 48 }, { k: "prod", x: 36, y: 62, z: 1, p: 4 }, { k: "txn", x: 66, y: 70, z: 4, id: "INV-2043", amt: 2150, how: "Wallet" },
  { k: "prod", x: 12, y: 80, z: 3, p: 5 }, { k: "stock", x: 48, y: 86, z: 2, item: "Basmati Rice 5kg", qty: 30 }, { k: "prod", x: 82, y: 88, z: 1, p: 2 },
];
export function SceneMotion() {
  return <Scene id="tour" index="01" label="A business in motion" title="Every sale sets something moving." copy="Products leave the shelf, deliveries arrive and receipts print. ZYRO gathers all of that motion into one clear picture of your shop." len={300} still={0.7} full>
    <div className={styles.field} aria-hidden="true">
      <div className={styles.focal}><i /><i /><i /></div>
      {chips.map((c, n) => <div key={n} className={`${styles.chip} ${styles["chip_" + c.k]}`} style={v({ "--x": c.x, "--y": c.y, "--z": c.z, "--n": n, "--dx": 50 - c.x, "--dy": 50 - c.y })}>
        {c.k === "prod" && (() => { const p = products[c.p]; return <><span className={styles.chipIcon}><p.Icon size={18} /></span><div><strong>{p.name}</strong><small>Rs {fmt(p.price)}</small></div></>; })()}
        {c.k === "txn" && <><span className={`${styles.chipIcon} ${styles.ok}`}><Check size={16} /></span><div><strong>{c.id}</strong><small>{c.how} · Rs {fmt(c.amt)}</small></div></>}
        {c.k === "stock" && <><span className={`${styles.chipIcon} ${styles.cool}`}><Truck size={17} /></span><div><strong>+{c.qty} received</strong><small>{c.item}</small></div></>}
      </div>)}
    </div>
  </Scene>;
}

/* ───────────── Scene 2: point of sale ───────────── */
const lines = [
  { p: products[0], a: 0.08, qty: posTracks.qtyBeans, total: posTracks.lineBeans },
  { p: products[1], a: 0.18, qty: "0:1", total: "0:1500" },
  { p: products[2], a: 0.28, qty: posTracks.qtyTea, total: posTracks.lineTea },
];
export function ScenePos() {
  return <Scene id="checkout" index="02" label="Point of sale" title="From first scan to final receipt." copy="Add items, change quantities, charge the customer and print the receipt. Every step stays fast, clear and on one screen." len={420}>
    <div className={styles.posWrap}>
      <div className={styles.receipt} aria-hidden="true">
        <strong>ZYRO</strong><small>Counter 01 · INV-2043</small><hr />
        <p><span>2 × Arabica Beans 1kg</span><b>3,600</b></p><p><span>1 × Cotton Tee M</span><b>1,500</b></p><p><span>3 × Green Tea Box</span><b>1,200</b></p><hr />
        <p><span>Subtotal</span><b>6,300</b></p><p><span>Tax 10%</span><b>630</b></p><p className={styles.grand}><span>Total paid</span><b>Rs 6,930</b></p>
        <i className={styles.barcode} /><small>Thank you for shopping</small>
      </div>
      <div className={styles.terminal}>
        <div className={styles.deviceBar}><span className={styles.dots}><i /><i /><i /></span><b>Counter 01</b><small>Sample sale</small></div>
        <div className={styles.terminalBody}>
          <div className={styles.tiles}>{products.map((p, i) => {
            const add = [0.08, 0.18, 0.28][i];
            return <div key={p.id} className={styles.tile} style={add ? v({ "--a": add }) : undefined}><p.Icon size={22} /><span>{p.name}</span><small>Rs {fmt(p.price)}</small></div>;
          })}</div>
          <div className={styles.cart}>
            <strong className={styles.cartTitle}>Current sale</strong>
            <ul>{lines.map(l => <li key={l.p.id} className={styles.line} style={v({ "--a": l.a })}>
              <span className={styles.lineIcon}><l.p.Icon size={16} /></span>
              <div><b>{l.p.name}</b><small>Rs {fmt(l.p.price)} each</small></div>
              <span className={styles.qty}>×<Num keys={l.qty} /></span>
              <Num className={styles.lineTotal} keys={l.total} />
            </li>)}</ul>
            <dl className={styles.sums}>
              <div><dt>Subtotal</dt><dd><Num keys={posTracks.subtotal} prefix="Rs " /></dd></div>
              <div><dt>Tax (10%)</dt><dd><Num keys={posTracks.tax} prefix="Rs " /></dd></div>
              <div className={styles.grandRow}><dt>Total</dt><dd><Num keys={posTracks.total} prefix="Rs " /></dd></div>
            </dl>
            <div className={styles.charge}><span className={styles.chargeIdle}>Charge customer</span><span className={styles.chargeDone}><Check size={17} /> Paid · Receipt printing</span></div>
          </div>
        </div>
      </div>
      <ol className={styles.pills}><li>Add items</li><li>Adjust quantity</li><li>Charge</li><li>Receipt</li></ol>
    </div>
  </Scene>;
}

/* ───────────── Scene 3: inventory ───────────── */
export function SceneInventory() {
  return <Scene id="inventory" index="03" label="Inventory" title="Stock that keeps up with every sale." copy="Shelf counts move the moment a sale completes. When an item crosses its low-stock threshold, ZYRO flags it so a delivery can be planned in time." len={380}>
    <div className={styles.stockWrap}>
      <div className={styles.toast} data-kind="sale"><span className={`${styles.chipIcon} ${styles.ok}`}><Receipt size={16} /></span><div><strong>Sale complete · INV-2043</strong><small>Beans −2 · Tee −1 · Green Tea −3</small></div></div>
      <div className={styles.panel}>
        <div className={styles.deviceBar}><span className={styles.dots}><i /><i /><i /></span><b>Main Store · Shelf counts</b><small>Sample data</small></div>
        <ul className={styles.stockList}>{stockRows.map((r, i) => {
          const keys = track(r.keys); const Icon = products.find(p => p.name === r.name)?.Icon ?? Boxes;
          return <li key={r.name} className={styles.stockRow} data-watch={r.watch ? "true" : undefined} style={v({ "--i": i, "--max": r.max })}>
            <span className={styles.rowIcon}><Icon size={18} /></span>
            <div className={styles.rowName}><strong>{r.name}</strong><small>{r.unit}{r.watch ? " · Low-stock threshold 8" : ""}</small></div>
            <div className={styles.meter}><i data-track={keys} data-var="--v" style={v({ "--v": r.keys[0][1] })} /></div>
            <Num className={styles.count} keys={keys} />
            {r.watch && <em className={styles.flag}>Low stock</em>}
          </li>;
        })}</ul>
      </div>
      <div className={styles.toast} data-kind="alert"><span className={`${styles.chipIcon} ${styles.warn}`}><Bell size={16} /></span><div><strong>Low stock · Green Tea Box</strong><small>6 left, below the threshold of 8</small></div></div>
      <div className={styles.toast} data-kind="delivery"><span className={`${styles.chipIcon} ${styles.cool}`}><Truck size={17} /></span><div><strong>Delivery received · +24</strong><small>Green Tea Box is back on the shelf</small></div></div>
    </div>
  </Scene>;
}

/* ───────────── Scene 4: analytics ───────────── */
const W = 400, H = 200;
const pts = cumulative.map((c, i) => [i * (W / (hourly.length - 1)), H - 14 - (c / cumulative.at(-1)!) * (H - 34)] as const);
const curve = pts.map(([x, y], i) => { if (!i) return `M${x.toFixed(1)},${y.toFixed(1)}`; const [px, py] = pts[i - 1]; const mx = (px + x) / 2; return `C${mx.toFixed(1)},${py.toFixed(1)} ${mx.toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`; }).join(" ");
const peak = hourly.indexOf(Math.max(...hourly));
const mix = [{ label: "Cash", s: 46 }, { label: "Card", s: 38 }, { label: "Wallet", s: 16 }];
export function SceneAnalytics() {
  const kpi = (a: number, b: number, to: number) => track([[a, 0], [b, to]]);
  return <Scene id="reports" index="04" label="Analytics" title="The whole day, at a glance." copy="Review revenue, transaction counts and your busiest hours from the sales you have already recorded, branch by branch or all together." len={380}>
    <div className={styles.dash}>
      <div className={styles.deviceBar}><span className={styles.dots}><i /><i /><i /></span><b>Today · All branches</b><small>Sample data</small></div>
      <div className={styles.kpis}>
        <div><small>Revenue</small><Num keys={kpi(0.08, 0.5, 482300)} prefix="Rs " /><em><TrendingUp size={13} /> vs yesterday</em></div>
        <div><small>Transactions</small><Num keys={kpi(0.1, 0.5, 128)} /><em>sales completed</em></div>
        <div><small>Average basket</small><Num keys={kpi(0.12, 0.5, 3768)} prefix="Rs " /><em>per transaction</em></div>
        <div><small>Growth</small><Num keys={kpi(0.14, 0.5, 18.4)} prefix="+" suffix="%" dec={1} /><em>day on day</em></div>
      </div>
      <div className={styles.charts}>
        <figure className={styles.lineChart}>
          <figcaption>Revenue through the day</figcaption>
          <div className={styles.plot}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cumulative revenue rising from 9 AM to 8 PM">
            {[0.25, 0.5, 0.75].map(g => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} className={styles.gridLine} />)}
            <path className={styles.area} d={`${curve} L${W},${H} L0,${H} Z`} />
            <path className={styles.stroke} d={curve} pathLength="1" />
            <circle className={styles.tip} cx={pts[peak][0]} cy={pts[peak][1]} r="5" />
          </svg>
          <span className={styles.peak} style={v({ "--px": (pts[peak][0] / W) * 100, "--py": (pts[peak][1] / H) * 100 })}>Peak 6 PM · Rs {fmt(hourly[peak] * 1000)}</span>
          </div>
          <div className={styles.axis} aria-hidden="true"><span>9 AM</span><span>12 PM</span><span>3 PM</span><span>6 PM</span><span>8 PM</span></div>
        </figure>
        <figure className={styles.bars}>
          <figcaption>Sales by hour</figcaption>
          <div>{hourly.map((h, i) => <span key={i} data-peak={i === peak} style={v({ "--h": (h / Math.max(...hourly)) * 100, "--i": i })}><i /><small>{hourLabels[i]}</small></span>)}</div>
        </figure>
        <figure className={styles.donut}>
          <figcaption>Payment mix</figcaption>
          <svg viewBox="0 0 42 42" role="img" aria-label="Cash 46%, card 38%, wallet 16%">
            <circle className={styles.donutTrack} cx="21" cy="21" r="15.9155" />
            {mix.map((m, i) => <circle key={m.label} className={styles.donutArc} data-i={i} cx="21" cy="21" r="15.9155" style={v({ "--s": m.s, "--o": -mix.slice(0, i).reduce((a, b) => a + b.s, 0) })} />)}
          </svg>
          <ul>{mix.map((m, i) => <li key={m.label} data-i={i}><i />{m.label}<b>{m.s}%</b></li>)}</ul>
        </figure>
      </div>
    </div>
  </Scene>;
}

/* ───────────── Scene 5: branches ───────────── */
export function SceneBranches() {
  return <Scene id="branches" index="05" label="Branches" title="One business. Every counter." copy="Run every location from a single workspace. Assign teams to branches, move stock between shops and keep every count aligned. Select a branch to look closer." len={360}>
    <div className={styles.netWrap}>
      <div className={styles.netTotal}><Store size={16} /><div><small>Network sales today</small><Num keys={track([[0.2, 0], [0.72, 482300]])} prefix="Rs " /></div></div>
      <BranchExplorer />
    </div>
  </Scene>;
}

/* ───────────── Scene 6: team ───────────── */
export function SceneTeam() {
  return <Scene id="team" index="06" label="Team" title="The right access for every role." copy="Owners, managers, cashiers and specialists each open the tools their role allows, and nothing more. Choose a role to see what it can do." len={340}>
    <RoleStage />
  </Scene>;
}

/* ───────────── Scene 7: final ───────────── */
const orbitIcons = [Store, Boxes, BarChart3, MapPin, Users, Wallet, RefreshCw];
export function SceneFinale({ configured }: { configured: boolean }) {
  return <section data-scene id="start" className={`${styles.scene} ${styles.finale}`} style={v({ "--len": 230 })} aria-labelledby="start-title">
    <div className={styles.stage}>
      <div className={styles.orbit} aria-hidden="true">
        <span className={styles.ring} /><span className={`${styles.ring} ${styles.ring2}`} /><span className={`${styles.ring} ${styles.ring3}`} />
        {orbitIcons.map((Icon, i) => <span key={i} className={styles.satellite} style={v({ "--a": (360 / orbitIcons.length) * i, "--i": i })}><Icon size={20} /></span>)}
        <div className={styles.core}><BrandLogo onDark /></div>
      </div>
      <div className={styles.finalCopy}>
        <h2 id="start-title">Your Business.<br /><em>One Intelligent Platform.</em></h2>
        <p>Create your workspace, add a branch and bring your first products onto the shelf.</p>
        <Actions configured={configured} primary="Start Your Free Trial" secondary={{ label: "Explore ZYRO", href: "/product-tour" }} />
      </div>
    </div>
  </section>;
}
