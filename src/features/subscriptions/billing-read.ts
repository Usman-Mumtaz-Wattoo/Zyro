import "server-only";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/permissions/workspace";
import type { BillingEvent, BillingPayment, BillingPlan, BillingSubscription } from "./billing-model";

type QueryError = { code?: string; message?: string; details?: string; hint?: string } | null | undefined;
// Supabase errors can contain echoed query values. Keep diagnostic wording, but
// remove identifiers, URLs, credentials and quoted/tuple values before logging.
function safeDiagnostic(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "unavailable";
  return value
    .replace(/\b(?:https?:\/\/|postgres(?:ql)?:\/\/)[^\s"']+/gi, "[redacted URL]")
    .replace(/\b(?:Bearer\s+|(?:token|access[_-]?token|refresh[_-]?token|api[_-]?key|password|secret|authorization)\s*[:=]\s*)[^\s,;]+/gi, "[redacted credential]")
    .replace(/\b[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted token]")
    .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, "[redacted email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[redacted ID]")
    .replace(/\([^()]*\)/g, "([redacted values])")
    .replace(/'[^']*'|"[^"]*"/g, "[redacted value]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 600);
}
export function billingFailure(error: QueryError): string | null {
  if (!error) return null;
  if (["42P01", "PGRST205"].includes(error.code ?? "")) return "Subscription database tables are unavailable. The subscription migration may still be pending for this environment.";
  if (["PGRST200", "42703", "42883"].includes(error.code ?? "")) return "The subscription database schema does not match this application version.";
  if (["42501", "PGRST301"].includes(error.code ?? "")) return "Your session is not authorized to read this subscription data.";
  return "Subscription data could not be loaded. Check the server diagnostics or try again later.";
}

function diagnose(section: string, error: QueryError) {
  if (error) console.error(`Billing read failed: section=${section} code=${safeDiagnostic(error.code)} message=${safeDiagnostic(error.message)} details=${safeDiagnostic(error.details)} hint=${safeDiagnostic(error.hint)}`);
  return billingFailure(error);
}

export async function readBilling(historyPage = 1, plansPage = 1) {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") notFound();
  const pageSize = 12;
  const count = (table: string, column: string) => client.from(table).select(column, { count: "exact", head: true }).eq("organization_id", organizationId).eq("active", true);
  const [subscription, plans, events, branches, staff, products] = await Promise.all([
    client.from("organization_subscriptions").select("*,subscription_plans!plan_id(*,plan_features(*))").eq("organization_id", organizationId).maybeSingle(),
    client.from("subscription_plans").select("*,plan_features(*)").eq("active", true).eq("visibility", "PUBLIC").is("archived_at", null).order("display_order").order("id").range((plansPage - 1) * pageSize, plansPage * pageSize),
    client.from("subscription_events").select("id,organization_id,event,previous_status,status,created_at").eq("organization_id", organizationId).order("created_at", { ascending: false }).order("id", { ascending: false }).range((historyPage - 1) * pageSize, historyPage * pageSize),
    count("branches", "id"), count("organization_memberships", "user_id"), count("products", "id"),
  ]);
  const [invoices, payments, eligibility] = await Promise.all([
    client.rpc("tenant_billing_invoices", { p_org: organizationId }),
    client.rpc("tenant_payment_history", { p_org: organizationId }),
    client.rpc("tenant_trial_eligibility", { p_org: organizationId }),
  ]);
  const current = subscription.error ? null : subscription.data as BillingSubscription | null;
  const history = events.error ? [] : (events.data ?? []) as BillingEvent[];
  const subscriptionFailure = diagnose("organization_subscriptions", subscription.error);
  const plansFailure = diagnose("subscription_plans/plan_features", plans.error);
  const eventsFailure = diagnose("subscription_events", events.error);
  const invoicesFailure = diagnose("tenant_billing_invoices", invoices.error);
  const paymentsFailure = diagnose("tenant_payment_history", payments.error);
  diagnose("tenant_trial_eligibility", eligibility.error);
  diagnose("branches", branches.error);
  diagnose("organization_memberships", staff.error);
  diagnose("products", products.error);
  if ((current && current.organization_id !== organizationId) || history.some(event => event.organization_id !== organizationId)) throw new Error("Unable to verify billing data ownership");
  if (current?.billing_interval === "FREE" && current.subscription_plans?.plan_type !== "FREE") throw new Error("Free subscription plan configuration is inconsistent");
  return {
    subscription: current, subscriptionError: Boolean(subscription.error), subscriptionFailure,
    plans: ((plans.error ? [] : plans.data ?? []) as BillingPlan[]).filter(plan => plan.active && plan.visibility === "PUBLIC" && plan.archived_at === null && plan.plan_type === "PAID" && plan.monthly_price_minor !== null && plan.yearly_price_minor !== null).slice(0, pageSize),
    plansError: Boolean(plans.error), plansFailure, morePlans: !plans.error && (plans.data?.length ?? 0) > pageSize,
    events: history.slice(0, pageSize), eventsError: Boolean(events.error), eventsFailure, moreEvents: history.length > pageSize,
    invoices: invoices.error ? [] : (Array.isArray(invoices.data) ? invoices.data : []) as { id: string; number: string; status: string; plan_id: string; billing_interval: string; currency: string; total_minor: number; amount_paid_minor: number; issue_date: string; paid_at: string | null }[],
    invoicesFailure,
    payments: payments.error ? [] : (Array.isArray(payments.data) ? payments.data : []) as BillingPayment[], paymentsFailure,
    trial: eligibility.error ? { eligible: false, days: null, plan: null } : eligibility.data as { eligible: boolean; days: number | null; plan: string | null },
    usage: { branches: branches.error ? null : branches.count, staff: staff.error ? null : staff.count, products: products.error ? null : products.count },
  };
}
