import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type Column = [header: string, pick: (row: Record<string, unknown>) => unknown];
const minor = (k: string) => (r: Record<string, unknown>) => r[k] === null || r[k] === undefined ? "" : (Number(r[k]) / 100).toFixed(2);
const v = (k: string) => (r: Record<string, unknown>) => r[k];

/** RFC 4180 CSV with spreadsheet formula-injection protection. */
export function toCsv(columns: Column[], rows: Record<string, unknown>[]) {
  const cell = (value: unknown) => {
    let text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return "﻿" + [columns.map(c => cell(c[0])).join(","), ...rows.map(r => columns.map(c => cell(c[1](r))).join(","))].join("\r\n") + "\r\n";
}

const pick = (sp: URLSearchParams, keys: Record<string, string>) => Object.fromEntries(Object.entries(keys).map(([param, key]) => [key, sp.get(param)?.slice(0, 100) || undefined]).filter(([, x]) => x));

const specs: Record<string, { fn: string; max: number; args: (sp: URLSearchParams) => Record<string, unknown>; columns: Column[]; paged?: boolean }> = {
  businesses: { fn: "platform_businesses", max: 1000, paged: true, args: sp => ({ p_filters: pick(sp, { search: "search", status: "status", billing: "billing", plan: "plan_id", from: "from", to: "to", country: "country" }), p_sort: sp.get("sort") ?? "created_at", p_desc: sp.get("dir") !== "asc" }),
    columns: [["Business ID", v("id")], ["Business", v("name")], ["Owner email", v("owner_email")], ["Plan", v("plan_name")], ["Billing interval", v("billing_interval")], ["Subscription status", v("subscription_status")],
      ["Business status", v("platform_status")], ["Branches", v("branches")], ["Users", v("users")], ["Country", v("country")], ["Currency", v("currency")], ["Registered", v("created_at")]] },
  users: { fn: "platform_users", max: 1000, paged: true, args: sp => ({ p_filters: pick(sp, { search: "search", status: "status", mfa: "mfa", role: "role", organization: "organization_id", from: "from", to: "to" }), p_sort: sp.get("sort") ?? "created_at", p_desc: sp.get("dir") !== "asc" }),
    columns: [["User ID", v("id")], ["Name", v("name")], ["Email", v("email")], ["Organization", v("organization_name")], ["Role", v("role")], ["Status", v("status")], ["Email verified", v("email_confirmed")],
      ["MFA", v("mfa_enabled")], ["Last login", v("last_sign_in_at")], ["Registered", v("created_at")]] },
  subscriptions: { fn: "platform_subscriptions", max: 1000, paged: true, args: sp => ({ p_filters: pick(sp, { search: "search", status: "status", plan: "plan_id", interval: "interval", payment: "payment_status", renewing: "renewing_days" }), p_sort: sp.get("sort") ?? "created_at", p_desc: sp.get("dir") !== "asc" }),
    columns: [["Subscription ID", v("organization_id")], ["Business", v("business_name")], ["Plan", v("plan_name")], ["Amount", minor("price_minor")], ["Currency", v("currency")], ["Interval", v("billing_interval")],
      ["Status", v("status")], ["Payment status", v("payment_status")], ["Start", v("created_at")], ["Period start", v("period_start")], ["Period end", v("period_end")], ["Trial end", v("trial_end")],
      ["Next renewal", v("renewal_at")], ["Cancels at period end", v("cancel_at_period_end")]] },
  invoices: { fn: "platform_invoices", max: 1000, paged: true, args: sp => ({ p_filters: { ...pick(sp, { search: "search", status: "status", organization: "organization_id", from: "from", to: "to" }), test: sp.get("test") ?? "exclude" } }),
    columns: [["Invoice number", v("number")], ["Business", v("business_name")], ["Type", v("kind")], ["Test", v("test_mode")], ["Issued", v("issue_date")], ["Due", v("due_date")], ["Period start", v("period_start")],
      ["Period end", v("period_end")], ["Subtotal", minor("subtotal_minor")], ["Discount", minor("discount_minor")], ["Tax", minor("tax_minor")], ["Total", minor("total_minor")], ["Paid", minor("amount_paid_minor")],
      ["Credited", minor("amount_credited_minor")], ["Currency", v("currency")], ["Status", v("status")]] },
  payments: { fn: "platform_payments", max: 1000, paged: true, args: sp => ({ p_filters: pick(sp, { search: "search", status: "status", environment: "environment", gateway: "gateway", from: "from", to: "to" }) }),
    columns: [["Transaction ID", v("id")], ["Gateway reference", v("gateway_reference")], ["External reference", v("external_reference")], ["Business", v("business_name")], ["Customer", v("customer_email")],
      ["Plan", v("plan_name")], ["Invoice", v("invoice_number")], ["Amount", minor("amount_minor")], ["Refunded", minor("refunded_minor")], ["Currency", v("currency")], ["Gateway", v("gateway")],
      ["Environment", v("environment")], ["Method", v("method")], ["Status", v("status")], ["Created", v("created_at")], ["Settled", v("succeeded_at")]] },
  audit: { fn: "platform_audit", max: 200, paged: true, args: sp => ({ p_filters: pick(sp, { search: "search", source: "source", severity: "severity", category: "category", resource: "resource_type", actor: "actor_id", organization: "organization_id", from: "from", to: "to" }) }),
    columns: [["Source", v("source")], ["Event ID", v("event_id")], ["Timestamp", v("created_at")], ["Action", v("event")], ["Actor", v("actor_email")], ["Actor ID", v("actor_id")], ["Resource", v("resource_type")],
      ["Resource ID", v("reference")], ["Business", v("organization_name")], ["Severity", v("severity")], ["Reason", v("reason")], ["IP", v("ip_address")], ["Details", v("details")]] },
};

export async function exportCsv(client: SupabaseClient, kind: string, sp: URLSearchParams): Promise<{ csv: string } | { error: string } | null> {
  if (kind === "revenue") {
    const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("to") ?? "") ? sp.get("to")! : new Date().toISOString().slice(0, 10);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("from") ?? "") && sp.get("range") === "custom" ? sp.get("from")! : new Date(Date.parse(to) - 364 * 864e5).toISOString().slice(0, 10);
    const currency = /^[A-Z]{3}$/.test(sp.get("currency") ?? "") ? sp.get("currency")! : "PKR";
    const { data, error } = await client.rpc("platform_revenue_series", { p_from: from, p_to: to, p_bucket: "month", p_currency: currency });
    if (error) return { error: "Revenue data could not be exported." };
    return { csv: toCsv([["Month", v("bucket")], ["Currency", () => currency], ["Cash collected", minor("collected")], ["Refunds", minor("refunds")], ["Net collected", (r) => ((Number(r.collected) - Number(r.refunds)) / 100).toFixed(2)],
      ["Invoiced", minor("invoiced")], ["MRR (end of month)", minor("mrr")], ["Paying customers", v("paying_customers")], ["Churned customers", v("churned")], ["New businesses", v("new_businesses")],
      ["Sandbox test payments (excluded)", minor("sandbox")]], (data ?? []) as Record<string, unknown>[]) };
  }
  const spec = specs[kind]; if (!spec) return null;
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; offset < 10000; offset += spec.max) {
    const { data, error } = await client.rpc(spec.fn, { ...spec.args(sp), p_limit: spec.max, p_offset: offset });
    if (error) return { error: "Export failed. Try narrowing the filters." };
    const page = (data as { rows?: Record<string, unknown>[] })?.rows ?? [];
    rows.push(...page);
    if (page.length < spec.max) break;
  }
  return { csv: toCsv(spec.columns, rows) };
}
