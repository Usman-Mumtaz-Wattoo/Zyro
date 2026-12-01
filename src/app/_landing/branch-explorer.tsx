"use client";

import { useState } from "react";
import { Check, MapPin, RefreshCw, Users } from "lucide-react";
import { branches } from "./data";
import styles from "./journey.module.css";

/** Hub-and-spoke map. Selecting a branch shows its sample figures; the lines draw and pulse as the scene scrolls. */
export function BranchExplorer() {
  const [selected, select] = useState(0);
  const branch = branches[selected];
  return <div className={styles.network}>
    <div className={styles.map}>
    <svg className={styles.wires} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {branches.map((b, i) => <g key={b.id} style={{ "--i": i } as React.CSSProperties} data-active={selected === i}>
        <line className={styles.wireBase} x1="50" y1="48" x2={b.x} y2={b.y} vectorEffect="non-scaling-stroke" />
        <line className={styles.wireFlow} x1="50" y1="48" x2={b.x} y2={b.y} vectorEffect="non-scaling-stroke" pathLength="1" />
      </g>)}
    </svg>
    <div className={styles.hub} aria-hidden="true"><span className={styles.hubRing} /><span className={styles.hubRing2} /><b>ZYRO</b><small>One platform</small></div>
    <div role="group" aria-label="Explore example branches">
      {branches.map((b, i) => <button key={b.id} type="button" className={styles.node} aria-pressed={selected === i} onClick={() => select(i)} style={{ "--nx": b.x, top: b.y + "%", "--i": i } as React.CSSProperties}>
        <MapPin size={16} /><span>{b.name}</span><i aria-hidden="true" />
      </button>)}
    </div>
    </div>
    <div className={styles.branchCard} aria-live="polite">
      <strong>{branch.name}</strong>
      <p>{branch.note}</p>
      <dl>
        <div><dt>Sales today</dt><dd>Rs {branch.sales.toLocaleString("en-US")}</dd></div>
        <div><dt><Users size={13} /> On shift</dt><dd>{branch.staff}</dd></div>
        <div><dt><RefreshCw size={13} /> Stock</dt><dd><Check size={14} /> Synced</dd></div>
      </dl>
    </div>
  </div>;
}
