import type { ReactNode } from "react";
import { Archive, Ban, CalendarPlus, NotebookPen, Pause, Pencil, Play, RefreshCcw, Repeat, RotateCcw, TicketPercent, XCircle } from "lucide-react";
import type { DialogProps, MenuItem } from "../client";
import { minorToMajorInput, money } from "../format";
import { styles as s } from "../ui";

export type PlanOption = { id: string; name: string; code?: string | null; plan_type: string; monthly_price_minor: number | null; yearly_price_minor: number | null; currency: string; active: boolean; archived_at: string | null; custom_pricing: boolean };
type DialogConfig = Omit<DialogProps, "trigger" | "open" | "onOpenChange">;

export function Field({ label, children, help, required, full }: { label: string; children: ReactNode; help?: ReactNode; required?: boolean; full?: boolean }) {
  return <label className={`${s.field} ${full ? s.full : ""}`}><span className={s.label}>{label}{required && <span className={s.req}>*</span>}</span>{children}{help && <span className={s.help}>{help}</span>}</label>;
}
export const Reason = ({ placeholder = "Explain why. This is recorded in the audit log." }: { placeholder?: string }) =>
  <Field label="Reason" required><textarea className={s.textarea} name="reason" required minLength={3} maxLength={500} placeholder={placeholder}/></Field>;

export function businessStatusDialog(org: { id: string; name: string }, status: "ACTIVE" | "SUSPENDED" | "ARCHIVED"): DialogConfig {
  const copy = {
    SUSPENDED: { title: `Suspend ${org.name}?`, desc: "Selling, catalog, inventory and settings changes are blocked immediately for every member. All business data is preserved and stays readable. You can reactivate at any time.", submit: "Suspend business" },
    ARCHIVED: { title: `Archive ${org.name}?`, desc: "Archiving blocks all changes like a suspension and marks the business as closed. Nothing is deleted. Permanent deletion requires a separate retention process.", submit: "Archive business" },
    ACTIVE: { title: `Reactivate ${org.name}?`, desc: "Members regain normal access according to their roles and subscription.", submit: "Reactivate business" },
  }[status];
  return { intent: "business.status", title: copy.title, description: copy.desc, submitLabel: copy.submit, danger: status !== "ACTIVE",
    hidden: { id: org.id, status }, confirmText: status === "ACTIVE" ? undefined : org.name, confirmLabel: status === "ACTIVE" ? undefined : "Type the business name to confirm",
    children: <Reason placeholder={status === "ACTIVE" ? "e.g. Payment dispute resolved" : "e.g. Chargeback fraud under investigation"}/> };
}

export function businessProfileDialog(org: { id: string; name: string }, p: Record<string, string | null> | null): DialogConfig {
  const v = (k: string) => p?.[k] ?? "";
  return { intent: "business.profile", title: "Edit platform details", description: `Platform-level metadata for ${org.name}. Tenant settings are not changed.`, submitLabel: "Save details",
    hidden: { id: org.id }, wide: true, icon: <Pencil size={16}/>, children: <div className={s.formGrid}>
      <Field label="Billing contact"><input className={s.input} name="billing_contact" maxLength={120} defaultValue={v("billing_contact")}/></Field>
      <Field label="Billing email"><input className={s.input} type="email" name="billing_email" maxLength={254} defaultValue={v("billing_email")}/></Field>
      <Field label="Phone"><input className={s.input} type="tel" name="phone" maxLength={40} defaultValue={v("phone")}/></Field>
      <Field label="Country" help="Two-letter ISO code, e.g. PK."><input className={s.input} name="country" maxLength={2} defaultValue={v("country")} style={{ textTransform: "uppercase" }}/></Field>
      <Field label="Timezone"><input className={s.input} name="timezone" maxLength={64} defaultValue={v("timezone") || "Asia/Karachi"}/></Field>
      <Field label="Tax ID / NTN"><input className={s.input} name="tax_id" maxLength={60} defaultValue={v("tax_id")}/></Field>
      <Field label="Billing address" full><textarea className={s.textarea} name="address" maxLength={300} defaultValue={v("address")}/></Field>
    </div> };
}

export const noteDialog = (org: { id: string; name: string }): DialogConfig => ({ intent: "business.note", title: "Add internal note", description: `Visible only to platform administrators. Recorded against ${org.name}.`,
  submitLabel: "Add note", hidden: { id: org.id }, icon: <NotebookPen size={16}/>,
  children: <Field label="Note" required><textarea className={s.textarea} name="body" required maxLength={2000} rows={5}/></Field> });

export function changePlanDialog(org: { id: string; name: string }, plans: PlanOption[], current?: { plan_id?: string; billing_interval?: string }): DialogConfig {
  const available = plans.filter(p => !p.archived_at);
  const price = (p: PlanOption) => p.plan_type === "FREE" ? "Free" : p.custom_pricing ? "Custom pricing" : `${money(p.monthly_price_minor, p.currency)}/mo · ${money(p.yearly_price_minor, p.currency)}/yr`;
  return { intent: "subscription.change_plan", title: "Change subscription plan", wide: true, icon: <Repeat size={16}/>, hidden: { id: org.id }, submitLabel: "Apply change",
    description: <>Upgrades on the same interval take effect now (a draft proration invoice is created). Moving from Free, a trial, or an ended period to a paid plan creates an invoice; <strong>the plan activates only when that invoice is paid</strong>.</>,
    children: <div className={s.formGrid}>
      <Field label="Plan" required full><select className={s.select} name="plan" required defaultValue={current?.plan_id ?? ""}>
        <option value="" disabled>Select a plan</option>{available.map(p => <option key={p.id} value={p.id}>{p.name} — {price(p)}{p.active ? "" : " (unpublished)"}</option>)}</select></Field>
      <Field label="Billing interval" required help="Free plans use the Free interval."><select className={s.select} name="interval" defaultValue={current?.billing_interval && current.billing_interval !== "FREE" ? current.billing_interval : "MONTHLY"}>
        <option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option><option value="FREE">Free (zero-price plan)</option></select></Field>
      <Field label="Effective" help="Period-end changes apply at renewal."><select className={s.select} name="timing" defaultValue="IMMEDIATE"><option value="IMMEDIATE">Immediately</option><option value="PERIOD_END">At end of current period</option></select></Field>
      <Field label="Custom price (major units)" help="Only for custom-priced plans such as Enterprise. Leave blank to use the plan price." full>
        <input className={s.input} name="custom_price" inputMode="decimal" placeholder="e.g. 25000.00"/></Field>
      <div className={s.full}><Reason placeholder="e.g. Customer requested upgrade for second branch"/></div>
    </div> };
}

export const extendTrialDialog = (org: { id: string; name: string }, maxNote?: string): DialogConfig => ({ intent: "subscription.extend_trial", title: "Extend trial", icon: <CalendarPlus size={16}/>,
  description: `Adds days to ${org.name}'s trial. The previous and new end dates are recorded.${maxNote ? " " + maxNote : ""}`, submitLabel: "Extend trial", hidden: { id: org.id },
  children: <><Field label="Additional days" required><input className={s.input} type="number" name="days" min={1} max={365} required defaultValue={7}/></Field><Reason placeholder="e.g. Onboarding delayed by data migration"/></> });

export function subscriptionActionDialog(org: { id: string; name: string }, action: "PAUSE" | "RESUME" | "CANCEL_NOW" | "CANCEL_AT_PERIOD_END" | "UNDO_CANCEL" | "REACTIVATE" | "SUSPEND" | "CLEAR_PENDING_CHANGE"): DialogConfig {
  const c = {
    PAUSE: ["Pause subscription", "Access to selling and edits is restricted while paused. Paused time is added back to the paid period on resume.", "Pause", false],
    RESUME: ["Resume subscription", "Restores access. The remaining paid period is extended by the time spent paused.", "Resume", false],
    CANCEL_NOW: ["Cancel immediately", "Ends the subscription now. History is kept and no refund is issued automatically.", "Cancel subscription", true],
    CANCEL_AT_PERIOD_END: ["Cancel at period end", "The business keeps access until the current period ends, then the subscription is cancelled.", "Schedule cancellation", false],
    UNDO_CANCEL: ["Withdraw scheduled cancellation", "The subscription will renew normally.", "Withdraw cancellation", false],
    REACTIVATE: ["Reactivate subscription", "Allowed while the paid period is still running. Otherwise issue a renewal invoice; payment reactivates it.", "Reactivate", false],
    SUSPEND: ["Suspend subscription", "Blocks entitlement-based access until reactivated.", "Suspend subscription", true],
    CLEAR_PENDING_CHANGE: ["Clear pending plan change", "Removes the scheduled or payment-pending plan change. Draft invoices are not deleted automatically.", "Clear change", false],
  }[action] as [string, string, string, boolean];
  return { intent: "subscription.action", title: c[0], description: c[1], submitLabel: c[2], danger: c[3], hidden: { id: org.id, action },
    confirmText: action === "CANCEL_NOW" ? org.name : undefined, confirmLabel: action === "CANCEL_NOW" ? "Type the business name to confirm" : undefined,
    children: <Reason placeholder={action.startsWith("CANCEL") ? "Cancellation reason (used in retention analytics)" : undefined}/> };
}

export const couponDialog = (org: { id: string; name: string }, hasCoupon: boolean): DialogConfig => hasCoupon
  ? { intent: "subscription.coupon", title: "Remove discount", description: "Future invoices will be billed at the full price.", submitLabel: "Remove discount", hidden: { id: org.id, remove: "1" }, children: <Reason/> }
  : { intent: "subscription.coupon", title: "Apply discount", icon: <TicketPercent size={16}/>, description: "Applies an active coupon to future invoices. Redemption limits and plan eligibility are checked.", submitLabel: "Apply coupon", hidden: { id: org.id },
      children: <><Field label="Coupon code" required><input className={s.input} name="code" required maxLength={40} style={{ textTransform: "uppercase" }}/></Field><Reason/></> };

export function subscriptionMenu(org: { id: string; name: string }, sub: { status: string; billing_interval: string; cancel_at_period_end?: boolean; pending_plan_id?: string | null; pending_plan_name?: string | null; period_end?: string | null; trial_end?: string | null; period_start?: string | null } | null, plans: PlanOption[]): MenuItem[] {
  const items: MenuItem[] = [{ kind: "dialog", label: "Change plan", icon: <Repeat size={15}/>, dialog: changePlanDialog(org, plans, sub ?? undefined) }];
  if (!sub) return [...items, { kind: "dialog", label: "Start trial", icon: <Play size={15}/>, dialog: { intent: "subscription.start_trial", title: "Start trial", description: "Starts the configured trial for this business (once per business).", submitLabel: "Start trial", hidden: { id: org.id } } }];
  const st = sub.status; const paid = sub.billing_interval !== "FREE";
  if (st === "TRIALING" || (st === "EXPIRED" && sub.trial_end && !sub.period_start)) items.push({ kind: "dialog", label: "Extend trial", icon: <CalendarPlus size={15}/>, dialog: extendTrialDialog(org) });
  if (st === "ACTIVE" && paid) items.push({ kind: "dialog", label: "Pause", icon: <Pause size={15}/>, dialog: subscriptionActionDialog(org, "PAUSE") });
  if (st === "PAUSED") items.push({ kind: "dialog", label: "Resume", icon: <Play size={15}/>, dialog: subscriptionActionDialog(org, "RESUME") });
  if (["CANCELLED", "SUSPENDED", "EXPIRED"].includes(st)) items.push({ kind: "dialog", label: "Reactivate", icon: <RotateCcw size={15}/>, dialog: subscriptionActionDialog(org, "REACTIVATE") });
  if (sub.pending_plan_id) items.push({ kind: "dialog", label: `Clear pending change (${sub.pending_plan_name ?? "plan"})`, icon: <RefreshCcw size={15}/>, dialog: subscriptionActionDialog(org, "CLEAR_PENDING_CHANGE") });
  items.push({ kind: "separator" });
  if (st === "ACTIVE" && paid && !sub.cancel_at_period_end) items.push({ kind: "dialog", label: "Cancel at period end", icon: <XCircle size={15}/>, dialog: subscriptionActionDialog(org, "CANCEL_AT_PERIOD_END") });
  if (sub.cancel_at_period_end && st === "ACTIVE") items.push({ kind: "dialog", label: "Withdraw cancellation", icon: <RotateCcw size={15}/>, dialog: subscriptionActionDialog(org, "UNDO_CANCEL") });
  if (["TRIALING", "ACTIVE", "PAST_DUE", "PAUSED"].includes(st)) {
    items.push({ kind: "dialog", label: "Suspend subscription", icon: <Ban size={15}/>, danger: true, dialog: subscriptionActionDialog(org, "SUSPEND") });
    items.push({ kind: "dialog", label: "Cancel immediately", icon: <Archive size={15}/>, danger: true, dialog: subscriptionActionDialog(org, "CANCEL_NOW") });
  }
  return items;
}

export const majorDefault = minorToMajorInput;
