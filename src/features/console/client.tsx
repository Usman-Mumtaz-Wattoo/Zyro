"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { createContext, useActionState, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle2, Copy, ExternalLink, MoreHorizontal, Printer, X, XCircle } from "lucide-react";
import s from "./console.module.css";
import { consoleAction, type ActionState } from "./actions";
import { count, money } from "./format";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
export const initialAction: ActionState = { ok: false, message: null, error: null, data: null, at: 0 };

// ---- Toasts -------------------------------------------------------------------
type Toast = { id: number; kind: "success" | "error"; text: string };
const ToastContext = createContext<(kind: Toast["kind"], text: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts(list => [...list.slice(-3), { id, kind, text }]);
    window.setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), kind === "error" ? 7000 : 4500);
  }, []);
  return <ToastContext.Provider value={push}>{children}
    <div className={s.toasts} aria-live="polite" role="status">{toasts.map(t => <div key={t.id} className={cx(s.toast, t.kind === "success" ? s.toastSuccess : s.toastError)}>
      {t.kind === "success" ? <CheckCircle2 size={16}/> : <XCircle size={16}/>}<p>{t.text}</p>
      <button type="button" className={cx(s.btn, s.ghost, s.iconBtn, s.sm)} aria-label="Dismiss" onClick={() => setToasts(list => list.filter(x => x.id !== t.id))}><X size={14}/></button>
    </div>)}</div>
  </ToastContext.Provider>;
}

// ---- Dialog ---------------------------------------------------------------------
function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
}

export type DialogProps = {
  intent: string; title: string; description?: ReactNode; submitLabel: string; hidden?: Record<string, string>;
  danger?: boolean; confirmText?: string; confirmLabel?: string; wide?: boolean; children?: ReactNode; icon?: ReactNode;
  onDone?: (state: ActionState) => void; navigateTo?: (data: Record<string, string>) => string | null;
  trigger?: { label: ReactNode; variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "dangerOutline"; size?: "sm"; icon?: ReactNode; ariaLabel?: string; disabled?: boolean };
  open?: boolean; onOpenChange?: (open: boolean) => void; defaultOpen?: boolean;
  /** e.g. "/platform-admin/invoices/{invoice}" — filled from the action result data. */
  redirectTemplate?: string;
};
function fill(template: string | undefined, data: Record<string, string> | null | undefined) {
  if (!template || !data) return null;
  let missing = false;
  const out = template.replace(/\{(\w+)\}/g, (_, k: string) => { const v = data[k]; if (!v) missing = true; return encodeURIComponent(v ?? ""); });
  return missing ? null : out;
}

/** Modal form bound to the console server action. Shows loading, prevents duplicate submits, and reports the real result. */
export function ActionDialog(props: DialogProps) {
  const { intent, title, description, submitLabel, hidden, danger, confirmText, confirmLabel, wide, children, icon, trigger, onDone, navigateTo, redirectTemplate } = props;
  const [ownOpen, setOwnOpen] = useState(Boolean(props.defaultOpen));
  const open = props.open ?? ownOpen;
  const setOpen = useCallback((v: boolean) => { if (props.onOpenChange) props.onOpenChange(v); else setOwnOpen(v); }, [props]);
  const [typed, setTyped] = useState("");
  const [dirty, setDirty] = useState(false);
  const toast = useToast(); const router = useRouter(); const titleId = useId();
  const [state, formAction, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const result = await consoleAction(prev, form);
    if (result.ok) {
      toast("success", result.message ?? "Done.");
      setOpen(false); setTyped(""); setDirty(false);
      onDone?.(result);
      const next = (result.data && navigateTo ? navigateTo(result.data) : null) ?? fill(redirectTemplate, result.data);
      if (next) router.push(next); else router.refresh();
    }
    return result;
  }, initialAction);
  const close = useCallback(() => {
    if (pending) return;
    if (dirty && !window.confirm("Discard unsaved changes?")) return;
    setOpen(false); setTyped(""); setDirty(false);
  }, [pending, dirty, setOpen]);
  useEscape(open, close);
  const blocked = Boolean(confirmText) && typed.trim() !== confirmText;
  const variant = trigger?.variant ?? "secondary";
  return <>
    {trigger && <button type="button" className={cx(s.btn, s[variant], trigger.size === "sm" && s.sm, !trigger.label && s.iconBtn)} onClick={() => setOpen(true)}
      aria-label={trigger.ariaLabel} disabled={trigger.disabled}>{trigger.icon}{trigger.label}</button>}
    {open && <div className={s.overlay} onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <form className={cx(s.dialog, wide && s.dialogWide)} role="dialog" aria-modal="true" aria-labelledby={titleId} action={formAction} onChange={() => setDirty(true)}>
        <div className={s.dialogHeader}>
          {(icon || danger) && <span className={cx(s.dialogIcon, danger && s.dialogIconDanger)}>{icon ?? <AlertTriangle size={17}/>}</span>}
          <div style={{ flex: 1 }}><h2 id={titleId}>{title}</h2>{description && <p>{description}</p>}</div>
          <button type="button" className={cx(s.btn, s.ghost, s.iconBtn, s.sm)} onClick={close} aria-label="Close"><X size={15}/></button>
        </div>
        <div className={s.dialogBody}>
          <input type="hidden" name="intent" value={intent}/>
          {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v}/>)}
          {children}
          {confirmText && <label className={s.field}><span className={s.label}>{confirmLabel ?? <>Type <strong className={s.mono}>{confirmText}</strong> to confirm</>}</span>
            <input className={s.input} name="confirm" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} aria-invalid={typed !== "" && blocked}/></label>}
          {state.error && !state.ok && <p className={s.fieldError} role="alert">{state.error}</p>}
        </div>
        <div className={s.dialogFooter}>
          <button type="button" className={cx(s.btn, s.secondary)} onClick={close} disabled={pending}>Cancel</button>
          <button type="submit" className={cx(s.btn, danger ? s.danger : s.primary)} disabled={pending || blocked}>{pending && <span className={s.spinner}/>}{pending ? "Working…" : submitLabel}</button>
        </div>
      </form>
    </div>}
  </>;
}

/** One-click server action (no fields) with loading state and toast. */
export function ActionButton({ intent, hidden, children, variant = "secondary", size, icon, onDone }: {
  intent: string; hidden?: Record<string, string>; children: ReactNode; variant?: "primary" | "secondary" | "outline" | "ghost"; size?: "sm"; icon?: ReactNode; onDone?: (state: ActionState) => void;
}) {
  const toast = useToast(); const router = useRouter();
  const [, formAction, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const result = await consoleAction(prev, form);
    toast(result.ok ? "success" : "error", (result.ok ? result.message : result.error) ?? "Done.");
    if (result.ok) { onDone?.(result); router.refresh(); }
    return result;
  }, initialAction);
  return <form action={formAction} style={{ display: "inline-flex" }}>
    <input type="hidden" name="intent" value={intent}/>
    {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v}/>)}
    <button className={cx(s.btn, s[variant], size === "sm" && s.sm)} disabled={pending}>{pending ? <span className={s.spinner}/> : icon}{children}</button>
  </form>;
}

/** Inline settings-style form (not a modal) with save/cancel and unsaved-change protection. */
export function InlineForm({ intent, hidden, children, submitLabel = "Save changes", danger, confirmText, className, redirectTemplate, alwaysEnabled }: {
  intent: string; hidden?: Record<string, string>; children: ReactNode; submitLabel?: string; danger?: boolean; confirmText?: string; className?: string; redirectTemplate?: string; alwaysEnabled?: boolean;
}) {
  const toast = useToast(); const router = useRouter();
  const [dirty, setDirty] = useState(false);
  const [typed, setTyped] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const result = await consoleAction(prev, form);
    toast(result.ok ? "success" : "error", (result.ok ? result.message : result.error) ?? "Done.");
    if (result.ok) { setDirty(false); setTyped(""); const next = fill(redirectTemplate, result.data); if (next) router.push(next); else router.refresh(); }
    return result;
  }, initialAction);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return <form ref={formRef} action={formAction} className={cx(s.stack, className)} onChange={() => setDirty(true)}>
    <input type="hidden" name="intent" value={intent}/>
    {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v}/>)}
    {children}
    {confirmText && dirty && <label className={s.field}><span className={s.label}>Type <strong className={s.mono}>{confirmText}</strong> to apply</span>
      <input className={s.input} name="confirm" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} style={{ maxWidth: 260 }}/></label>}
    {state.error && !state.ok && <p className={s.fieldError} role="alert">{state.error}</p>}
    <div className={s.formActions}>
      {dirty && <button type="button" className={cx(s.btn, s.secondary)} disabled={pending} onClick={() => { formRef.current?.reset(); setDirty(false); setTyped(""); }}>Discard</button>}
      <button className={cx(s.btn, danger ? s.danger : s.primary)} disabled={pending || (!dirty && !alwaysEnabled) || (Boolean(confirmText) && typed !== confirmText)}>{pending && <span className={s.spinner}/>}{pending ? "Saving…" : submitLabel}</button>
    </div>
  </form>;
}

// ---- Row action menu --------------------------------------------------------------
export type MenuItem =
  | { kind: "link"; label: string; href: string; icon?: ReactNode; external?: boolean }
  | { kind: "dialog"; label: string; icon?: ReactNode; danger?: boolean; dialog: Omit<DialogProps, "trigger" | "open" | "onOpenChange">; disabled?: boolean }
  | { kind: "separator" };

export function RowMenu({ items, label = "Actions" }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const active = dialog !== null ? items[dialog] : null;
  return <div className={s.menuWrap} ref={ref}>
    <button type="button" className={cx(s.btn, s.ghost, s.iconBtn, s.sm)} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(v => !v)}><MoreHorizontal size={16}/></button>
    {open && <div className={s.menu} role="menu">{items.map((item, i) => item.kind === "separator" ? <div key={i} className={s.menuSep} role="separator"/>
      : item.kind === "link" ? <Link key={i} role="menuitem" className={s.menuItem} href={item.href} target={item.external ? "_blank" : undefined} onClick={() => setOpen(false)}>{item.icon}{item.label}</Link>
      : <button key={i} type="button" role="menuitem" disabled={item.disabled} className={cx(s.menuItem, item.danger && s.menuDanger)} onClick={() => { setOpen(false); setDialog(i); }}>{item.icon}{item.label}</button>)}
    </div>}
    {active && active.kind === "dialog" && <ActionDialog {...active.dialog} danger={active.danger ?? active.dialog.danger} open onOpenChange={v => { if (!v) setDialog(null); }}/>}
  </div>;
}

// ---- Small utilities ------------------------------------------------------------
export function AutoSubmitSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(s.select, props.className)} onChange={e => e.currentTarget.form?.requestSubmit()}/>;
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className={cx(s.btn, s.ghost, s.iconBtn, s.sm)} aria-label={label} title={copied ? "Copied" : label}
    onClick={() => { navigator.clipboard?.writeText(value).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }); }}>
    {copied ? <Check size={13}/> : <Copy size={13}/>}</button>;
}

export function PrintButton({ label = "Print / Save as PDF" }: { label?: string }) {
  return <button type="button" className={cx(s.btn, s.secondary)} onClick={() => window.print()}><Printer size={15}/>{label}</button>;
}

export function OpenUrlNotice({ url }: { url: string }) {
  return <a className={cx(s.btn, s.primary)} href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15}/>Open Safepay sandbox checkout</a>;
}

/** Sandbox checkout: creates the session then opens Safepay in a new tab. */
export function SandboxCheckout({ invoiceId, disabled }: { invoiceId: string; disabled?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  return <div className={s.row}>
    <ActionDialog intent="invoice.sandbox_checkout" hidden={{ id: invoiceId }} title="Create Safepay sandbox checkout" submitLabel="Create checkout"
      description="Creates a Safepay SANDBOX payment session for the outstanding balance. Use Safepay's published test cards. Payment status is confirmed server-side before the invoice is updated."
      trigger={{ label: "Test payment", variant: "outline", disabled }} onDone={r => setUrl(r.data?.url ?? null)}>
      <p className={s.help} style={{ margin: 0 }}>This is TEST DATA. It never changes a real subscription and is excluded from revenue reports.</p>
    </ActionDialog>
    {url && <OpenUrlNotice url={url}/>}
  </div>;
}

/** Container width for crisp, unscaled SVG charts. */
function useWidth(fallback = 720): [(el: HTMLDivElement | null) => void, number] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(entries => { const w = Math.round(entries[0]?.contentRect.width ?? 0); if (w > 0) setWidth(w); });
    ro.observe(el); return () => ro.disconnect();
  }, [el]);
  return [setEl, Math.max(280, width)];
}

// ---- Charts ---------------------------------------------------------------------------
export type Series = { name: string; color: string; values: number[]; dashed?: boolean };
export function AreaChart({ labels, series, kind = "money", currency = "PKR", height = 260 }: { labels: string[]; series: Series[]; kind?: "money" | "count"; currency?: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth(); const H = height, P = { l: 64, r: 12, t: 12, b: 26 };
  const all = series.flatMap(x => x.values);
  const max = Math.max(kind === "money" ? 10000 : 4, ...all), min = Math.min(0, ...all);
  const nice = useMemo(() => { const raw = (max - min) / 4; const mag = 10 ** Math.floor(Math.log10(raw || 1)); return Math.ceil(raw / mag) * mag; }, [max, min]);
  const top = Math.ceil(max / nice) * nice, bottom = Math.floor(min / nice) * nice || 0;
  const x = (i: number) => P.l + (labels.length <= 1 ? 0 : (i / (labels.length - 1)) * (W - P.l - P.r));
  const y = (v: number) => P.t + (1 - (v - bottom) / (top - bottom || 1)) * (H - P.t - P.b);
  const fmt = (v: number) => kind === "money" ? money(v, currency, { compact: true }) : count(v);
  const ticks = Array.from({ length: Math.round((top - bottom) / nice) + 1 }, (_, i) => bottom + i * nice);
  const step = Math.max(1, Math.ceil(labels.length / Math.max(3, Math.floor(W / 90))));
  if (!labels.length) return <p className={s.muted}>No data in this range.</p>;
  return <div className={s.chart} ref={box}>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map(x => x.name).join(", ")} onMouseLeave={() => setHover(null)}
      onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W;
        const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (labels.length - 1)); setHover(Math.min(labels.length - 1, Math.max(0, i))); }}>
      {ticks.map(t => <g key={t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="var(--c-border)" strokeDasharray={t === 0 ? undefined : "2 4"}/>
        <text x={P.l - 8} y={y(t) + 4} textAnchor="end" fontSize="10.5" fill="var(--c-faint)">{fmt(t)}</text></g>)}
      {labels.map((l, i) => i % step === 0 && <text key={l + i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--c-faint)">{l}</text>)}
      {series.map((ser, si) => {
        const d = ser.values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join("");
        return <g key={ser.name}>
          {si === 0 && !ser.dashed && <path d={`${d}L${x(ser.values.length - 1)},${y(bottom)}L${x(0)},${y(bottom)}Z`} fill={ser.color} opacity="0.08"/>}
          <path d={d} fill="none" stroke={ser.color} strokeWidth="1.8" strokeDasharray={ser.dashed ? "4 4" : undefined} strokeLinejoin="round" strokeLinecap="round"/>
        </g>;
      })}
      {hover !== null && <g><line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} stroke="var(--c-border-strong)"/>
        {series.map(ser => <circle key={ser.name} cx={x(hover)} cy={y(ser.values[hover] ?? 0)} r="3.5" fill="var(--c-surface)" stroke={ser.color} strokeWidth="2"/>)}</g>}
    </svg>
    {hover !== null && <div className={s.chartTip} style={{ left: `${(x(hover) / W) * 100}%`, top: `${(Math.min(...series.map(ser => y(ser.values[hover] ?? 0))) / H) * 100}%` }}>
      <strong>{labels[hover]}</strong>{series.map(ser => <div key={ser.name} className={s.between} style={{ gap: 16 }}><span style={{ color: ser.color }}>{ser.name}</span><span className={s.tabular}>{kind === "money" ? money(ser.values[hover] ?? 0, currency) : count(ser.values[hover] ?? 0)}</span></div>)}
    </div>}
    <div className={s.legend} style={{ marginTop: 8 }}>{series.map(ser => <span key={ser.name}><i style={{ background: ser.color }}/>{ser.name}</span>)}</div>
  </div>;
}

export function StackedBars({ labels, series, height = 220 }: { labels: string[]; series: Series[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth(); const H = height, P = { l: 36, r: 8, t: 10, b: 24 };
  const totals = labels.map((_, i) => series.reduce((sum, ser) => sum + Math.max(0, ser.values[i] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const bw = ((W - P.l - P.r) / Math.max(labels.length, 1)) * 0.62;
  const x = (i: number) => P.l + ((i + 0.5) / labels.length) * (W - P.l - P.r);
  const h = (v: number) => (v / max) * (H - P.t - P.b);
  const step = Math.max(1, Math.ceil(labels.length / Math.max(3, Math.floor(W / 90))));
  if (!labels.length) return <p className={s.muted}>No data in this range.</p>;
  return <div className={s.chart} ref={box}>
    <svg viewBox={`0 0 ${W} ${H}`} onMouseLeave={() => setHover(null)} role="img" aria-label={series.map(x => x.name).join(", ")}>
      <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} stroke="var(--c-border)"/>
      <text x={P.l - 6} y={P.t + 8} textAnchor="end" fontSize="10.5" fill="var(--c-faint)">{count(max)}</text>
      {labels.map((l, i) => { let acc = 0; return <g key={l + i} onMouseEnter={() => setHover(i)}>
        <rect x={x(i) - bw / 2 - 4} y={P.t} width={bw + 8} height={H - P.t - P.b} fill="transparent"/>
        {series.map(ser => { const v = Math.max(0, ser.values[i] ?? 0); const r = <rect key={ser.name} x={x(i) - bw / 2} y={H - P.b - h(acc + v)} width={bw} height={h(v)} rx="2" fill={ser.color} opacity={hover === null || hover === i ? 1 : 0.55}/>; acc += v; return r; })}
        {i % step === 0 && <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--c-faint)">{l}</text>}
      </g>; })}
    </svg>
    {hover !== null && <div className={s.chartTip} style={{ left: `${(x(hover) / W) * 100}%`, top: `${((H - P.b - h(totals[hover])) / H) * 100}%` }}>
      <strong>{labels[hover]}</strong>{series.map(ser => <div key={ser.name} className={s.between} style={{ gap: 16 }}><span style={{ color: ser.color }}>{ser.name}</span><span className={s.tabular}>{count(ser.values[hover] ?? 0)}</span></div>)}
    </div>}
    <div className={s.legend} style={{ marginTop: 8 }}>{series.map(ser => <span key={ser.name}><i style={{ background: ser.color }}/>{ser.name}</span>)}</div>
  </div>;
}
