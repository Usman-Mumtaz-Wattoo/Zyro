"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient as createAnonClient } from "@supabase/supabase-js";
import { requireOwner } from "@/features/platform/access";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { signOut } from "@/features/auth/actions";
import { parseMajor } from "./format";
import { parseSection, sectionById } from "./settings-schema";
import { checkoutUrl, createPassport, createTracker, ingestKeyDigest, reconcile, safepayConfig, safepayStatus, SafepayError } from "./safepay";

export type ActionState = { ok: boolean; message: string | null; error: string | null; data?: Record<string, string> | null; at: number };

const uuid = z.uuid();
const reason = z.string().trim().min(3, "Add a reason (at least 3 characters).").max(500);
const text = (form: FormData, key: string) => { const v = form.get(key); return typeof v === "string" ? v.trim() : ""; };
const fail = (error: string): ActionState => ({ ok: false, message: null, error, data: null, at: Date.now() });
const done = (message: string, data?: Record<string, string>): ActionState => ({ ok: true, message, error: null, data: data ?? null, at: Date.now() });

// RPC messages raised by ZYRO functions are written for display; other errors are generic.
const SAFE_CODES = new Set(["22023", "23505", "23514", "P0001", "42501"]);
function rpcError(error: { code?: string; message?: string } | null, fallback: string) {
  if (!error) return null;
  if (["PGRST202", "42883"].includes(error.code ?? "")) return "This action needs the latest Control Center database migration.";
  if (error.code === "42501" && /owner required|permission required/i.test(error.message ?? "")) return "Your session is not authorized for this action. Verify again and retry.";
  if (SAFE_CODES.has(error.code ?? "") && error.message && error.message.length < 240) return error.message;
  console.error(`console action failed: code=${error.code ?? "unknown"}`);
  return fallback;
}

function moneyField(form: FormData, key: string, required: boolean): { value: bigint | null } | { error: string } {
  const raw = text(form, key);
  if (!raw) return required ? { error: "Enter an amount." } : { value: null };
  const parsed = parseMajor(raw);
  return parsed === null ? { error: "Enter a valid amount with at most two decimal places." } : { value: parsed };
}

const paths = ["/platform-admin"];
function refresh(...extra: string[]) { for (const p of [...paths, ...extra]) revalidatePath(p, "layout"); }

type Handler = (form: FormData, ctx: Awaited<ReturnType<typeof requireOwner>>) => Promise<ActionState>;

const handlers: Record<string, Handler> = {
  // ---- Businesses ---------------------------------------------------------
  "business.status": async (form, { client }) => {
    const input = z.object({ id: uuid, status: z.enum(["ACTIVE", "SUSPENDED", "ARCHIVED"]), reason, confirm: z.string().max(200) })
      .safeParse({ id: text(form, "id"), status: text(form, "status"), reason: text(form, "reason"), confirm: text(form, "confirm") });
    if (!input.success) return fail(input.error.issues[0]?.message ?? "Check the form.");
    const { error } = await client.rpc("platform_set_business_status", { p_org: input.data.id, p_status: input.data.status, p_reason: input.data.reason, p_confirm_name: input.data.confirm });
    const msg = rpcError(error, "The business status could not be changed."); if (msg) return fail(msg);
    return done(input.data.status === "ACTIVE" ? "Business reactivated." : input.data.status === "SUSPENDED" ? "Business suspended. Data is preserved." : "Business archived. Data is preserved.");
  },
  "business.profile": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); if (!id.success) return fail("Invalid business.");
    const profile = z.object({
      country: z.string().regex(/^[A-Za-z]{2}$/, "Use a two-letter country code.").or(z.literal("")),
      phone: z.string().max(40), address: z.string().max(300), timezone: z.string().max(64),
      billing_email: z.email("Enter a valid billing email.").or(z.literal("")), billing_contact: z.string().max(120), tax_id: z.string().max(60),
    }).safeParse(Object.fromEntries(["country", "phone", "address", "timezone", "billing_email", "billing_contact", "tax_id"].map(k => [k, text(form, k)])));
    if (!profile.success) return fail(profile.error.issues[0]?.message ?? "Check the form.");
    const { error } = await client.rpc("platform_save_business_profile", { p_org: id.data, p_profile: profile.data });
    const msg = rpcError(error, "Business details could not be saved."); if (msg) return fail(msg);
    return done("Business details saved.");
  },
  "business.note": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); const body = text(form, "body");
    if (!id.success || !body || body.length > 2000) return fail("Write a note of up to 2,000 characters.");
    const { error } = await client.rpc("platform_add_business_note", { p_org: id.data, p_body: body });
    const msg = rpcError(error, "The note could not be saved."); if (msg) return fail(msg);
    return done("Internal note added.");
  },
  // ---- Users ----------------------------------------------------------------
  "user.status": async (form, { client }) => {
    const input = z.object({ id: uuid, status: z.enum(["ACTIVE", "SUSPENDED"]), reason }).safeParse({ id: text(form, "id"), status: text(form, "status"), reason: text(form, "reason") });
    if (!input.success) return fail(input.error.issues[0]?.message ?? "Check the form.");
    const { error } = await client.rpc("platform_set_user_status", { p_user: input.data.id, p_status: input.data.status, p_reason: input.data.reason });
    const msg = rpcError(error, "The account status could not be changed."); if (msg) return fail(msg);
    return done(input.data.status === "SUSPENDED" ? "Account suspended and signed out everywhere." : "Account reactivated.");
  },
  "user.revoke_sessions": async (form, { client }) => {
    const input = z.object({ id: uuid, reason }).safeParse({ id: text(form, "id"), reason: text(form, "reason") });
    if (!input.success) return fail(input.error.issues[0]?.message ?? "Check the form.");
    const { data, error } = await client.rpc("platform_revoke_user_sessions", { p_user: input.data.id, p_reason: input.data.reason });
    const msg = rpcError(error, "Sessions could not be revoked."); if (msg) return fail(msg);
    return done(`${Number(data ?? 0)} session(s) revoked. Existing access tokens expire within the Auth JWT lifetime.`);
  },
  "user.password_reset": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); if (!id.success) return fail("Invalid user.");
    const { data: email, error } = await client.rpc("platform_user_email", { p_user: id.data });
    if (error || typeof email !== "string" || !email) return fail(rpcError(error, "This account has no email address.") ?? "This account has no email address.");
    const config = getSupabaseConfig(); if (!config) return fail("Supabase is not configured.");
    const base = new URL(process.env.SITE_URL ?? "http://localhost:3000").origin;
    const anon = createAnonClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: sendError } = await anon.auth.resetPasswordForEmail(email, { redirectTo: `${base}/auth/callback?next=/account/update-password` });
    if (sendError) return fail("Supabase Auth did not accept the reset request. Check Auth rate limits and SMTP settings.");
    await client.rpc("platform_log_password_reset", { p_user: id.data });
    return done("Password reset email requested from Supabase Auth.");
  },
  // ---- Subscriptions ---------------------------------------------------------
  "subscription.change_plan": async (form, { client }) => {
    const input = z.object({ id: uuid, plan: uuid, interval: z.enum(["FREE", "MONTHLY", "YEARLY"]), timing: z.enum(["IMMEDIATE", "PERIOD_END"]), reason })
      .safeParse({ id: text(form, "id"), plan: text(form, "plan"), interval: text(form, "interval"), timing: text(form, "timing") || "IMMEDIATE", reason: text(form, "reason") });
    if (!input.success) return fail(input.error.issues[0]?.message ?? "Choose a plan, interval and reason.");
    const custom = moneyField(form, "custom_price", false); if ("error" in custom) return fail(custom.error);
    const { data, error } = await client.rpc("platform_change_subscription_plan", { p_org: input.data.id, p_plan: input.data.plan, p_interval: input.data.interval,
      p_timing: input.data.timing, p_reason: input.data.reason, p_custom_price_minor: custom.value?.toString() ?? null });
    const msg = rpcError(error, "The plan change was rejected."); if (msg) return fail(msg);
    const result = (data ?? {}) as { result?: string; draft_invoice_id?: string | null };
    refresh();
    if (result.result === "pending_payment") return done("Draft invoice created. The new plan activates when the invoice is paid.", result.draft_invoice_id ? { invoice: result.draft_invoice_id } : undefined);
    if (result.result === "scheduled") return done("Change scheduled for the end of the current billing period.");
    return done(result.draft_invoice_id ? "Plan changed. A draft proration invoice is ready for review." : "Plan changed.", result.draft_invoice_id ? { invoice: result.draft_invoice_id } : undefined);
  },
  "subscription.action": async (form, { client }) => {
    const input = z.object({ id: uuid, action: z.enum(["PAUSE", "RESUME", "CANCEL_NOW", "CANCEL_AT_PERIOD_END", "UNDO_CANCEL", "REACTIVATE", "SUSPEND", "CLEAR_PENDING_CHANGE"]), reason })
      .safeParse({ id: text(form, "id"), action: text(form, "action"), reason: text(form, "reason") });
    if (!input.success) return fail(input.error.issues[0]?.message ?? "Check the form.");
    const { error } = await client.rpc("platform_subscription_action", { p_org: input.data.id, p_action: input.data.action, p_reason: input.data.reason });
    const msg = rpcError(error, "The subscription change was rejected."); if (msg) return fail(msg);
    const labels: Record<string, string> = { PAUSE: "Subscription paused.", RESUME: "Subscription resumed; paused time was added to the period.", CANCEL_NOW: "Subscription cancelled.",
      CANCEL_AT_PERIOD_END: "Cancellation scheduled for the end of the period.", UNDO_CANCEL: "Scheduled cancellation withdrawn.", REACTIVATE: "Subscription reactivated.",
      SUSPEND: "Subscription suspended.", CLEAR_PENDING_CHANGE: "Pending plan change cleared." };
    return done(labels[input.data.action]);
  },
  "subscription.extend_trial": async (form, { client }) => {
    const input = z.object({ id: uuid, days: z.coerce.number().int().min(1).max(365), reason }).safeParse({ id: text(form, "id"), days: text(form, "days"), reason: text(form, "reason") });
    if (!input.success) return fail(input.error.issues[0]?.message ?? "Enter 1–365 days and a reason.");
    const { error } = await client.rpc("platform_extend_trial", { p_org: input.data.id, p_days: input.data.days, p_reason: input.data.reason });
    const msg = rpcError(error, "The trial could not be extended."); if (msg) return fail(msg);
    return done(`Trial extended by ${input.data.days} day(s).`);
  },
  "subscription.start_trial": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); if (!id.success) return fail("Invalid business.");
    const { error } = await client.rpc("enroll_organization_trial", { p_org: id.data });
    const msg = rpcError(error, "The trial could not be started. Check the trial configuration."); if (msg) return fail(msg);
    return done("Trial started (businesses receive at most one trial).");
  },
  "subscription.coupon": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); const code = text(form, "code").toUpperCase(); const r = reason.safeParse(text(form, "reason"));
    if (!id.success || !r.success) return fail("Enter a reason (at least 3 characters).");
    if (form.get("remove") === "1") {
      const { error } = await client.rpc("platform_remove_coupon", { p_org: id.data, p_reason: r.data });
      const msg = rpcError(error, "The discount could not be removed."); if (msg) return fail(msg);
      return done("Discount removed for future invoices.");
    }
    if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code)) return fail("Enter a valid coupon code.");
    const { error } = await client.rpc("platform_apply_coupon", { p_org: id.data, p_code: code, p_reason: r.data });
    const msg = rpcError(error, "The coupon could not be applied."); if (msg) return fail(msg);
    return done(`Coupon ${code} applied to future invoices.`);
  },
  // ---- Trials ------------------------------------------------------------------
  "trial.configure": async (form, { client }) => {
    const days = z.coerce.number().int().min(1).max(365).safeParse(text(form, "days"));
    if (!days.success) return fail("Trial duration must be 1–365 days.");
    const plan = text(form, "plan");
    if (plan && !uuid.safeParse(plan).success) return fail("Choose a valid plan.");
    const policy = parseSection("trials", form);
    if ("error" in policy) return fail(policy.error);
    const { error } = await client.rpc("configure_trial", { p_days: days.data, p_plan: plan || null, p_enabled: form.get("enabled") === "on" });
    const msg = rpcError(error, "Trial configuration was rejected. Choose an active paid plan."); if (msg) return fail(msg);
    const { error: policyError } = await client.rpc("platform_settings_save", { p_section: "trials", p_value: policy.value, p_reason: null });
    const msg2 = rpcError(policyError, "The trial policy could not be saved."); if (msg2) return fail(msg2);
    return done("Trial configuration saved. Existing trials keep their dates.");
  },
  // ---- Plans & coupons ----------------------------------------------------------
  "plan.save": async (form, { client }) => {
    const id = text(form, "id");
    if (id && !uuid.safeParse(id).success) return fail("Invalid plan.");
    if (text(form, "plan_type") === "FREE") return fail("ZYRO no longer offers new Free plans.");
    const type = "PAID";
    const custom = false;
    const monthly = moneyField(form, "monthly", false), yearly = moneyField(form, "yearly", false);
    if ("error" in monthly) return fail(`Monthly price: ${monthly.error}`);
    if ("error" in yearly) return fail(`Yearly price: ${yearly.error}`);
    if (!monthly.value || !yearly.value || monthly.value <= 0n || yearly.value <= 0n) return fail("Published plans require positive monthly and yearly prices.");
    const base = z.object({ name: z.string().trim().min(1, "Plan name is required.").max(120), code: z.string().regex(/^([a-z0-9][a-z0-9_-]{1,39})?$/, "Identifier: 2–40 lowercase letters, digits, - or _."),
      description: z.string().max(2000), currency: z.string().regex(/^[A-Z]{3}$/, "Currency must be a 3-letter code."), display_order: z.coerce.number().int().min(-1000).max(1000),
      visibility: z.enum(["PUBLIC", "HIDDEN"]) }).safeParse({ name: text(form, "name"), code: text(form, "code").toLowerCase(), description: text(form, "description"),
      currency: text(form, "currency").toUpperCase() || "PKR", display_order: text(form, "display_order") || "0", visibility: text(form, "visibility") || "PUBLIC" });
    if (!base.success) return fail(base.error.issues[0]?.message ?? "Check the plan details.");
    const features: Record<string, { enabled: boolean; limit: number | null }> = {};
    for (const key of ["pos", "catalog", "inventory", "purchasing", "branches", "staff", "products", "monthly_invoices", "storage_mb", "reports_standard", "reports_advanced", "multi_branch", "analytics", "priority_support"]) {
      const enabled = form.get(`f_${key}`) === "on"; const rawLimit = text(form, `l_${key}`);
      if (!enabled && !rawLimit && !form.has(`f_${key}_present`)) continue;
      const limit = rawLimit === "" ? null : Number(rawLimit);
      if (limit !== null && (!Number.isInteger(limit) || limit < 0 || limit > 2147483647)) return fail(`Invalid limit for ${key.replaceAll("_", " ")}.`);
      features[key] = { enabled, limit };
    }
    const { data, error } = await client.rpc("platform_save_paid_plan", { p_id: id || null, p_plan: { ...base.data, plan_type: type, custom_pricing: custom,
      recommended: form.get("recommended") === "on",
      monthly_price_minor: monthly.value.toString(), yearly_price_minor: yearly.value.toString(),
      active: form.get("active") === "on", features } });
    const msg = rpcError(error, "The plan could not be saved."); if (msg) return fail(msg);
    return done(id ? "Plan saved. Existing subscribers keep their recorded price." : "Plan created.", { id: String(data) });
  },
  "plan.duplicate": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); if (!id.success) return fail("Invalid plan.");
    const { data, error } = await client.rpc("platform_duplicate_plan", { p_id: id.data });
    const msg = rpcError(error, "The plan could not be duplicated."); if (msg) return fail(msg);
    return done("Plan duplicated as a hidden, unpublished draft.", { id: String(data) });
  },
  "plan.archive": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); if (!id.success) return fail("Invalid plan.");
    const archive = text(form, "archive") !== "false";
    const { error } = await client.rpc("platform_archive_plan", { p_id: id.data, p_archive: archive });
    const msg = rpcError(error, "The plan could not be updated."); if (msg) return fail(msg);
    return done(archive ? "Plan archived. Existing subscribers are unaffected." : "Plan restored as unpublished.");
  },
  "coupon.save": async (form, { client }) => {
    const id = text(form, "id");
    if (id) {
      if (!uuid.safeParse(id).success) return fail("Invalid coupon.");
      const max = text(form, "max_redemptions"); const expires = text(form, "expires_at");
      const { error } = await client.rpc("platform_save_coupon", { p_id: id, p_coupon: { active: form.get("active") === "on", description: text(form, "description"),
        max_redemptions: max ? Number(max) : null, expires_at: expires ? new Date(`${expires}T23:59:59+05:00`).toISOString() : null } });
      const msg = rpcError(error, "The coupon could not be saved."); if (msg) return fail(msg);
      return done("Coupon updated.");
    }
    const kind = text(form, "kind") === "FIXED" ? "FIXED" : "PERCENT";
    const pct = Number(text(form, "percent")); const amount = moneyField(form, "amount", kind === "FIXED");
    if ("error" in amount) return fail(amount.error);
    if (kind === "PERCENT" && (!Number.isFinite(pct) || pct <= 0 || pct > 100 || Math.round(pct * 100) !== pct * 100)) return fail("Percentage must be between 0.01 and 100.");
    const duration = z.enum(["ONCE", "REPEATING", "FOREVER"]).safeParse(text(form, "duration")); if (!duration.success) return fail("Choose a duration.");
    const cycles = text(form, "duration_cycles"); const max = text(form, "max_redemptions"); const expires = text(form, "expires_at");
    const { error } = await client.rpc("platform_save_coupon", { p_id: null, p_coupon: {
      code: text(form, "code").toUpperCase(), description: text(form, "description"), kind,
      percent_bps: kind === "PERCENT" ? Math.round(pct * 100) : null, amount_minor: kind === "FIXED" ? amount.value?.toString() : null,
      currency: kind === "FIXED" ? (text(form, "currency").toUpperCase() || "PKR") : null, duration: duration.data,
      duration_cycles: duration.data === "REPEATING" ? Number(cycles) : null, applies_to_interval: text(form, "applies_to_interval") || "ANY",
      eligible_plan_ids: form.getAll("eligible_plan_ids").filter((v): v is string => typeof v === "string" && uuid.safeParse(v).success),
      max_redemptions: max ? Number(max) : null, expires_at: expires ? new Date(`${expires}T23:59:59+05:00`).toISOString() : null, active: true } });
    const msg = rpcError(error, "The coupon could not be created."); if (msg) return fail(msg);
    return done("Coupon created.");
  },
  // ---- Invoices & payments ------------------------------------------------------
  "invoice.create": async (form, { client }) => {
    const org = uuid.safeParse(text(form, "organization")); if (!org.success) return fail("Choose a business.");
    const kind = z.enum(["RENEWAL", "ACTIVATION", "MANUAL"]).safeParse(text(form, "kind")); if (!kind.success) return fail("Choose an invoice type.");
    const test = form.get("test_mode") === "on";
    let payload: Record<string, unknown> = { kind: kind.data, test_mode: test };
    if (kind.data === "MANUAL") {
      const lines = [];
      for (let i = 0; i < 10; i++) {
        const desc = text(form, `line_${i}_description`); if (!desc) continue;
        const qty = Number(text(form, `line_${i}_quantity`) || "1"); const unit = parseMajor(text(form, `line_${i}_unit`));
        if (!Number.isInteger(qty) || qty < 1 || qty > 100000 || unit === null) return fail(`Check line ${i + 1}: quantity and unit price are required.`);
        lines.push({ description: desc.slice(0, 300), quantity: qty, unit_minor: unit.toString() });
      }
      if (!lines.length) return fail("Add at least one line item.");
      payload = { ...payload, lines, currency: text(form, "currency").toUpperCase() || "PKR", notes: text(form, "notes").slice(0, 1000) };
    } else {
      const plan = text(form, "plan"); const interval = text(form, "interval");
      if (plan && !uuid.safeParse(plan).success) return fail("Choose a valid plan.");
      payload = { ...payload, ...(plan ? { plan_id: plan } : {}), ...(interval ? { interval } : {}) };
    }
    const { data, error } = await client.rpc("platform_create_invoice", { p_org: org.data, p_invoice: payload });
    const msg = rpcError(error, "The invoice could not be created."); if (msg) return fail(msg);
    return done("Draft invoice created.", { invoice: String(data) });
  },
  "invoice.action": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); const action = z.enum(["ISSUE", "VOID", "DELETE_DRAFT", "MARK_SENT"]).safeParse(text(form, "action"));
    if (!id.success || !action.success) return fail("Invalid invoice action.");
    const r = text(form, "reason");
    if (action.data === "VOID" && r.length < 3) return fail("Add a reason for voiding.");
    const { data, error } = await client.rpc("platform_invoice_action", { p_invoice: id.data, p_action: action.data, p_reason: r || null });
    const msg = rpcError(error, "The invoice action failed."); if (msg) return fail(msg);
    const labels = { ISSUE: `Invoice ${(data as { number?: string })?.number ?? ""} issued.`, VOID: "Invoice voided.", DELETE_DRAFT: "Draft discarded.", MARK_SENT: "Recorded as sent." };
    return done(labels[action.data]);
  },
  "invoice.credit": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); const amount = moneyField(form, "amount", true); const r = reason.safeParse(text(form, "reason"));
    if (!id.success) return fail("Invalid invoice."); if ("error" in amount) return fail(amount.error); if (!r.success) return fail(r.error.issues[0].message);
    const { data, error } = await client.rpc("platform_issue_credit_note", { p_invoice: id.data, p_amount_minor: amount.value!.toString(), p_reason: r.data });
    const msg = rpcError(error, "The credit note could not be issued."); if (msg) return fail(msg);
    return done(`Credit note ${String(data)} issued.`);
  },
  "invoice.offline_payment": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); const amount = moneyField(form, "amount", true);
    if (!id.success) return fail("Invalid invoice."); if ("error" in amount) return fail(amount.error);
    const method = z.enum(["BANK_TRANSFER", "CASH", "CHEQUE", "OTHER"]).safeParse(text(form, "method")); if (!method.success) return fail("Choose a payment method.");
    const ref = text(form, "reference"); if (ref.length < 3 || ref.length > 120) return fail("Enter the bank or receipt reference.");
    const received = text(form, "received_at"); if (!/^\d{4}-\d{2}-\d{2}$/.test(received)) return fail("Enter the date the funds were received.");
    if (form.get("verified") !== "on") return fail("Confirm that you verified the funds in the bank account or cash register.");
    const { data, error } = await client.rpc("platform_record_offline_payment", { p_invoice: id.data, p_amount_minor: amount.value!.toString(), p_method: method.data,
      p_reference: ref, p_received_at: new Date(`${received}T12:00:00+05:00`).toISOString(), p_confirmation: text(form, "confirm") });
    const msg = rpcError(error, "The payment could not be recorded."); if (msg) return fail(msg);
    const outcome = (data as { outcome?: string })?.outcome;
    return done(outcome === "subscription_activated" ? "Payment recorded and the subscription period was activated." : "Payment recorded.");
  },
  "invoice.sandbox_checkout": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); if (!id.success) return fail("Invalid invoice.");
    const config = safepayConfig(); const status = safepayStatus();
    if (status.liveRequested) return fail("SAFEPAY_ENVIRONMENT must be 'sandbox'. Live collection is disabled.");
    if (!config) return fail("Add SAFEPAY_SANDBOX_API_KEY and SAFEPAY_SANDBOX_SECRET_KEY to the server environment first.");
    if (!status.siteUrl) return fail("Set SITE_URL so Safepay can return the payer to ZYRO.");
    const { data: inv, error: readError } = await client.rpc("platform_invoice_detail", { p_invoice: id.data });
    const invoice = inv as { number?: string; test_mode?: boolean; total_minor?: number; amount_paid_minor?: number; amount_credited_minor?: number; currency?: string; status?: string } | null;
    if (readError || !invoice) return fail("Invoice not found.");
    if (!invoice.test_mode) return fail("Sandbox checkout is limited to TEST invoices.");
    const outstanding = BigInt(invoice.total_minor ?? 0) - BigInt(invoice.amount_paid_minor ?? 0) - BigInt(invoice.amount_credited_minor ?? 0);
    if (outstanding <= 0n) return fail("This invoice has no outstanding balance.");
    try {
      const tracker = await createTracker(config, outstanding, invoice.currency ?? "PKR", invoice.number ?? id.data);
      const { error } = await client.rpc("platform_start_gateway_payment", { p_invoice: id.data, p_tracker: tracker, p_environment: "SANDBOX" });
      const msg = rpcError(error, "The sandbox session could not be recorded."); if (msg) return fail(msg);
      const tbt = await createPassport(config);
      const ret = `${status.siteUrl}/api/billing/safepay/return?invoice=${id.data}`;
      return done("Sandbox checkout created. Complete it with Safepay test card details.", { url: checkoutUrl({ tracker, tbt, redirectUrl: ret, cancelUrl: `${ret}&cancelled=1` }), tracker });
    } catch (e) {
      return fail(e instanceof SafepayError ? `${e.message}. Check the sandbox credentials.` : "Safepay sandbox could not be reached.");
    }
  },
  "payment.check": async (form) => {
    const tracker = text(form, "tracker"); if (!/^track_[A-Za-z0-9-]{8,100}$/.test(tracker)) return fail("This payment has no gateway tracker.");
    const result = await reconcile(tracker, "manual_check");
    if (result.error) return fail(result.error);
    const outcomes: Record<string, string> = { succeeded: "Safepay confirmed the payment. The TEST invoice is updated.", failed: "Safepay reports the payment did not complete.",
      pending: "Payment is still in progress at Safepay.", already_settled: "Payment was already settled.", needs_review: "Safepay reports completion, but the amount could not be read. Review manually.",
      amount_mismatch: "Safepay's confirmed amount did not match. The payment was marked failed.", duplicate: "No change since the last check." };
    return done(outcomes[result.outcome ?? ""] ?? `Gateway result: ${result.outcome}`);
  },
  "payment.refund": async (form, { client }) => {
    const id = uuid.safeParse(text(form, "id")); const amount = moneyField(form, "amount", true); const r = reason.safeParse(text(form, "reason"));
    if (!id.success) return fail("Invalid payment."); if ("error" in amount) return fail(amount.error); if (!r.success) return fail(r.error.issues[0].message);
    const { error } = await client.rpc("platform_record_refund", { p_payment: id.data, p_amount_minor: amount.value!.toString(), p_reason: r.data, p_reference: text(form, "reference") || null });
    const msg = rpcError(error, "The refund could not be recorded."); if (msg) return fail(msg);
    return done("Refund recorded.");
  },
  "billing.run_cycle": async (_form, { client }) => {
    const { data, error } = await client.rpc("platform_run_billing_cycle");
    const msg = rpcError(error, "The billing cycle could not run."); if (msg) return fail(msg);
    const r = (data ?? {}) as Record<string, number>;
    return done(`Billing cycle complete: ${r.renewal_invoices ?? 0} renewal invoice(s), ${r.past_due ?? 0} past due, ${r.trials_expired ?? 0} trial(s) expired, ${r.invoices_overdue ?? 0} invoice(s) overdue.`);
  },
  // ---- Settings -------------------------------------------------------------------
  "settings.save": async (form, { client }) => {
    const section = text(form, "section");
    if (!sectionById(section) || section === "trials") return fail("Unknown settings section.");
    const parsed = parseSection(section, form); if ("error" in parsed) return fail(parsed.error);
    if (["operations", "payments", "security"].includes(section) && text(form, "confirm") !== "CONFIRM") return fail("Type CONFIRM to apply this sensitive change.");
    const { error } = await client.rpc("platform_settings_save", { p_section: section, p_value: parsed.value, p_reason: text(form, "reason") || null });
    const msg = rpcError(error, "Settings could not be saved."); if (msg) return fail(msg);
    return done("Settings saved.");
  },
  "settings.ingest_key": async (_form, { client }) => {
    const digest = ingestKeyDigest(); if (!digest) return fail("Set ZYRO_BILLING_INGEST_SECRET (at least 32 random characters) in the server environment first.");
    const { error } = await client.rpc("platform_set_ingest_key", { p_sha256_hex: digest });
    const msg = rpcError(error, "The ingest key could not be registered."); if (msg) return fail(msg);
    return done("Server ingest key registered. Only its SHA-256 digest is stored in the database.");
  },
  "settings.test_safepay": async () => {
    const config = safepayConfig();
    if (!config) return fail(safepayStatus().liveRequested ? "SAFEPAY_ENVIRONMENT must be 'sandbox'." : "Sandbox API key and secret key are not configured.");
    try { await createPassport(config); return done("Connected to the Safepay sandbox. Credentials are valid."); }
    catch (e) { return fail(e instanceof SafepayError ? `${e.message}. Check the sandbox secret key.` : "Safepay sandbox could not be reached from the server."); }
  },
  "admin.signout_all": async (form, { client }) => {
    if (text(form, "confirm") !== "SIGN OUT") return fail("Type SIGN OUT to confirm.");
    await client.rpc("platform_record_session_event", { p_event: "admin.logout" }).then(() => undefined, () => undefined);
    const { error } = await client.auth.signOut({ scope: "global" });
    if (error) return fail("Sessions could not be revoked. Try again.");
    return done("All owner sessions were revoked. Sign in again with your authenticator.", { next: "login" });
  },
  "admin.role": async (form, { client }) => {
    const input = z.object({ id: uuid, role: z.enum(["BILLING_ADMIN", "SUPPORT_ADMIN", "ANALYST", "SECURITY_AUDITOR"]), reason }).safeParse({ id: text(form, "id"), role: text(form, "role"), reason: text(form, "reason") });
    if (!input.success) return fail(input.error.issues[0]?.message ?? "Check the form.");
    const { error } = await client.rpc("platform_set_admin_role", { p_user: input.data.id, p_role: input.data.role, p_active: text(form, "active") !== "false", p_reason: input.data.reason });
    const msg = rpcError(error, "The administrator role could not be changed."); if (msg) return fail(msg);
    return done("Administrator role updated.");
  },
};

/** Single entry point for Control Center mutations. */
export async function consoleAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const intent = text(form, "intent");
  const handler = handlers[intent];
  if (!handler) return fail("Unknown action.");
  const ctx = await requireOwner();
  try {
    const result = await handler(form, ctx);
    if (result.ok) refresh();
    return result;
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect / notFound
    console.error(`console action crashed: intent=${intent}`);
    return fail("Something went wrong. No partial changes were applied.");
  }
}

export async function consoleSignOut() {
  try { const { client } = await requireOwner(); await client.rpc("platform_record_session_event", { p_event: "admin.logout" }); } catch { /* still sign out */ }
  await signOut();
}
