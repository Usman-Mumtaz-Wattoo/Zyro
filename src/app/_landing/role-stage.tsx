"use client";

import { useState } from "react";
import { Calculator, Check, Crown, ShoppingBag, Boxes, UserRound, Minus } from "lucide-react";
import { abilities, roleNames } from "./data";
import styles from "./journey.module.css";

const icons = { OWNER: Crown, MANAGER: UserRound, CASHIER: ShoppingBag, INVENTORY_MANAGER: Boxes, ACCOUNTANT: Calculator } as const;

/** Role picker plus an access matrix that mirrors the app's real permission grants. */
export function RoleStage() {
  const [active, setActive] = useState(0);
  const role = roleNames[active];
  return <div className={styles.roles}>
    <div className={styles.roleRow} role="group" aria-label="Choose a role">
      {roleNames.map((r, i) => { const Icon = icons[r.id]; return <button key={r.id} type="button" aria-pressed={active === i} onClick={() => setActive(i)} style={{ "--i": i } as React.CSSProperties}>
        <span className={styles.avatar}><Icon size={20} /></span><strong>{r.label}</strong>
      </button>; })}
    </div>
    <div className={styles.matrix} aria-live="polite">
      <header><strong>{role.label}</strong><span>{role.blurb}</span></header>
      <ul>
        {abilities.map((a, i) => { const on = (a.roles as readonly string[]).includes(role.id); return <li key={a.id} data-on={on} style={{ "--i": i } as React.CSSProperties}>
          <span className={styles.tick}>{on ? <Check size={14} aria-label="Allowed" /> : <Minus size={14} aria-label="Not allowed" />}</span>{a.label}
        </li>; })}
      </ul>
    </div>
  </div>;
}
