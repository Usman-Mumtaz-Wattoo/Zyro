import Link from "next/link";
import { requireOwner } from "@/features/platform/access";
import { changeSubscription, configureTrial, savePlan, enrollOrganization } from "./actions";
import { features } from "./model";
import styles from "./admin.module.css";

const featureLabels: Record<string, string> = {
  pos: "POS terminal", catalog: "Product catalog", inventory: "Inventory management",
  purchasing: "Purchasing", branches: "Branches", staff: "Staff accounts", products: "Products",
};

function PlanForm({ plan, expand = false }: { plan?: {
  id: string; name: string; description: string | null; plan_type: string;
  monthly_price_minor: number | null; yearly_price_minor: number | null; currency: string;
  display_order: number; active: boolean;
  plan_features?: { feature: string; enabled: boolean; limit_value: number | null }[];
}; expand?: boolean }) {
  const money = (minor: number | null) => minor === null ? "Not configured" :
    new Intl.NumberFormat("en-PK", { style: "currency", currency: plan?.currency ?? "PKR" }).format(minor / 100);
  return <details className={styles.plan} open={expand || undefined}>
    <summary><span className={styles.planTitle}><strong>{plan?.name ?? "Create a new plan"}</strong>
      <small>{plan ? `${plan.plan_type === "FREE" ? "Permanent Free" : "Paid / trial"} · ${plan.active ? "Published" : "Unpublished"}` : "Set prices and entitlements before publishing"}</small></span>
      {plan && <span className={styles.pricing}>{plan.plan_type === "FREE" ? "No recurring price" : `${money(plan.monthly_price_minor)} / month · ${money(plan.yearly_price_minor)} / year`}</span>}
      <span className={styles.edit}>{plan ? "Edit plan" : "Configure plan"}</span></summary>
    <form action={savePlan} className={styles.form}>
      <input type="hidden" name="id" value={plan?.id ?? ""}/>
      <div className={styles.fields}>
        <label>Plan name<input name="name" required maxLength={120} defaultValue={plan?.name ?? ""} placeholder="e.g. Your chosen plan name"/></label>
        <label>Plan type<input value="Paid subscription" readOnly /></label>
      </div>
      <label>Description<textarea name="description" maxLength={2000} rows={3} defaultValue={plan?.description ?? ""} placeholder="Describe the businesses this plan serves."/></label>
      <div className={styles.fields}>
        <label>Monthly price (minor units)<input name="monthly" type="number" min="1" step="1" defaultValue={plan?.monthly_price_minor ?? ""} placeholder="e.g. 249900 means PKR 2,499"/></label>
        <label>Yearly price (minor units)<input name="yearly" type="number" min="1" step="1" defaultValue={plan?.yearly_price_minor ?? ""} placeholder="e.g. 2499000 means PKR 24,990"/></label>
      </div>
      <p className={styles.hint}>Prices use minor currency units. ZYRO does not offer a permanent free plan.</p>
      <div className={styles.fields}>
        <label>Currency code<input name="currency" required maxLength={3} pattern="[A-Z]{3}" defaultValue={plan?.currency ?? "PKR"} placeholder="PKR"/></label>
        <label>Display order<input name="order" type="number" required step="1" defaultValue={plan?.display_order ?? 0}/></label>
      </div>
      <fieldset className={styles.features}><legend>Features and limits</legend>
        <p className={styles.hint}>Only enabled features are available. A blank maximum means unlimited; zero prevents new usage.</p>
        <div className={styles.featureGrid}>{features.map(feature => {
          const setting = plan?.plan_features?.find(entry => entry.feature === feature);
          return <div className={styles.feature} key={feature}>
            <label className={styles.check}><input type="checkbox" name={feature} defaultChecked={setting?.enabled ?? false}/>{featureLabels[feature]}</label>
            {["branches", "staff", "products"].includes(feature) && <label>Maximum active count<input type="number" min="0" step="1" name={feature + "Limit"} defaultValue={setting?.limit_value ?? ""} placeholder="Unlimited if blank"/></label>}
          </div>;
        })}</div>
      </fieldset>
      <label className={styles.check}><input name="active" type="checkbox" defaultChecked={plan?.active ?? false}/>Publish for new assignments</label>
      <button className="button" type="submit">{plan ? "Save changes" : "Create plan"}</button>
    </form>
  </details>;
}

export async function SubscriptionAdmin({ section }: { section: string }) {
  const { client } = await requireOwner();
  const { data: plans, error } = await client.from("subscription_plans").select("*,plan_features(*)").order("display_order").limit(100);
  if (error) return <p role="status">Subscription configuration is unavailable. The subscription migration may still be pending.</p>;
  if (section === "plans-and-pricing") return <div className={styles.layout}>
    <div className={styles.hero}><span className={styles.kicker}>COMMERCIAL CATALOG</span><h2>Plans built around your business model</h2>
      <p>Set actual prices, limits and availability. Only published plans appear to business owners. Existing subscriptions keep their recorded history.</p>
      <strong>{plans?.length ?? 0} configured · {plans?.filter(p => p.active).length ?? 0} published</strong></div>
    <PlanForm expand={!plans?.length}/>
    {plans?.length ? <><h2 className={styles.sectionTitle}>Configured plans</h2>{plans.map(plan => <PlanForm key={plan.id} plan={plan}/>)}</>
      : <p className={styles.empty}>No commercial plans exist yet. Create one using your approved prices and limits.</p>}
  </div>;
  if (section === "trial-configuration") {
    const { data: config, error: failure } = await client.from("trial_configuration").select("*").single();
    if (failure || !config) return <p role="alert">Trial configuration could not be loaded. No settings were changed.</p>;
    const paidPlans = plans?.filter(p => p.active && p.plan_type === "PAID" && p.code === "starter") ?? [];
    return <div className={styles.layout}>
      <div className={styles.hero}><span className={styles.kicker}>NEW BUSINESS ENROLLMENT</span><h2>{config.enabled ? "Free trials are active" : "Free trials are paused"}</h2>
        <p>Trial settings apply when a new business is enrolled. Existing trial dates and organizations are not changed.</p>
        <strong>{config.duration_days} day duration · {paidPlans.length} published paid plans eligible</strong></div>
      <form action={configureTrial} className={styles.formCard}>
        <h2>Trial rules</h2><p className={styles.hint}>Select an active paid plan before enabling trials. Permanent Free plans cannot be used as a trial.</p>
        <div className={styles.fields}>
          <label>Trial duration (days)<input name="days" type="number" min="1" max="365" required defaultValue={config.duration_days}/>
            <small>Between 1 and 365 days. Each business receives at most one trial.</small></label>
          <label>Plan available during trial<select name="plan" defaultValue={config.plan_id ?? ""}><option value="">No trial plan selected</option>
            {paidPlans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <small>Choose a published paid plan with the features trial customers may use.</small></label>
        </div>
        {!paidPlans.length && <p className={styles.empty}>There is no published paid plan. <Link href="/platform-admin/plans-and-pricing">Configure plans →</Link></p>}
        <label className={styles.check}><input type="checkbox" name="enabled" defaultChecked={config.enabled}/>Enable trial enrollment for new businesses</label>
        <button className="button" type="submit">Save trial rules</button>
      </form>
    </div>;
  }
  const { data: subscriptions, error: failure } = await client.from("organization_subscriptions").select("*").order("created_at", { ascending: false }).limit(100);
  if (failure) return <p>Subscriptions are unavailable.</p>;
  return <div className="form-stack"><p>Most recent 100 subscriptions. Activation and renewals await verified payment integration.</p>
    <form action={enrollOrganization} className="setup-card form-stack"><h2>Enroll an existing business</h2><p>Starts the configured trial once. Existing subscriptions retain their original dates and status.</p><label>Business ID<input name="organization" required placeholder="Organization UUID"/></label><button className="button">Enroll in trial</button></form>
    {!subscriptions?.length && <p>No subscriptions have been created.</p>}
    {subscriptions?.map(s => <article className="setup-card" key={s.organization_id}><h2>{plans?.find(p => p.id === s.plan_id)?.name ?? "Assigned plan"}</h2><p>Business {s.organization_id}</p><p>{s.status} · {s.billing_interval}</p>{s.billing_interval === "FREE" ? <p>Free plan — no scheduled expiry or renewal</p> : s.trial_end && <p>Trial ends {new Date(s.trial_end).toLocaleString()}</p>}
      <form action={changeSubscription}><input type="hidden" name="organization" value={s.organization_id}/><label>Change status<select name="status"><option value="CANCELLED">Cancel immediately</option><option value="SUSPENDED">Suspend</option>{s.billing_interval !== "FREE" && <option value="EXPIRED">Expire if due</option>}</select></label><button className="button secondary">Apply status</button></form>
      </article>)}
  </div>;
}
