import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

// Safepay SANDBOX only. Endpoints follow Safepay's official Node SDK
// (@sfpy/node-core 0.3.x) and developer docs. Live collection is deliberately
// impossible here: there is no live base URL in this module.
const SANDBOX_API = "https://sandbox.api.getsafepay.com";
const SANDBOX_CHECKOUT = "https://sandbox.api.getsafepay.com/embedded/";

export type SafepayConfig = { apiKey: string; secretKey: string; webhookSecret: string | null; ingestSecret: string | null };

export function safepayStatus() {
  const env = (process.env.SAFEPAY_ENVIRONMENT ?? "sandbox").trim().toLowerCase();
  return {
    environment: "sandbox" as const,
    liveRequested: env !== "sandbox",
    apiKey: Boolean(process.env.SAFEPAY_SANDBOX_API_KEY?.trim()),
    secretKey: Boolean(process.env.SAFEPAY_SANDBOX_SECRET_KEY?.trim()),
    webhookSecret: Boolean(process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET?.trim()),
    ingestSecret: (process.env.ZYRO_BILLING_INGEST_SECRET?.trim().length ?? 0) >= 32,
    siteUrl: process.env.SITE_URL?.trim().replace(/\/$/, "") || null,
  };
}

export function safepayConfig(): SafepayConfig | null {
  const status = safepayStatus();
  if (status.liveRequested || !status.apiKey || !status.secretKey) return null;
  return {
    apiKey: process.env.SAFEPAY_SANDBOX_API_KEY!.trim(),
    secretKey: process.env.SAFEPAY_SANDBOX_SECRET_KEY!.trim(),
    webhookSecret: process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET?.trim() || null,
    ingestSecret: status.ingestSecret ? process.env.ZYRO_BILLING_INGEST_SECRET!.trim() : null,
  };
}

export function ingestKeyDigest() {
  const secret = process.env.ZYRO_BILLING_INGEST_SECRET?.trim();
  return secret && secret.length >= 32 ? createHash("sha256").update(secret, "utf8").digest("hex") : null;
}

async function call(path: string, init: { method: "GET" | "POST"; body?: unknown }, config: SafepayConfig) {
  const response = await fetch(SANDBOX_API + path, {
    method: init.method,
    headers: { Accept: "application/json", "Content-Type": "application/json", "x-sfpy-merchant-secret": config.secretKey },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  let json: unknown = null;
  try { json = await response.json(); } catch { /* non-JSON error body */ }
  if (!response.ok) throw new SafepayError(`Safepay sandbox returned HTTP ${response.status}`, response.status);
  return json as Record<string, unknown>;
}

export class SafepayError extends Error { constructor(message: string, readonly status?: number) { super(message); } }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});

/** Creates a payment tracker (payment session) for an amount in minor units. */
export async function createTracker(config: SafepayConfig, amountMinor: bigint, currency: string, orderId: string, source = "zyro-control-center", customer?: string) {
  const json = await call("/order/payments/v3/", { method: "POST", body: {
    merchant_api_key: config.apiKey, intent: "CYBERSOURCE", mode: "payment", currency,
    amount: Number(amountMinor), metadata: { order_id: orderId, source }, ...(customer ? { user: customer } : {}),
  } }, config);
  const tracker = obj(obj(obj(json).data).tracker);
  const token = typeof tracker.token === "string" ? tracker.token : null;
  if (!token || !/^track_[A-Za-z0-9-]{8,100}$/.test(token)) throw new SafepayError("Safepay did not return a tracker token");
  if (tracker.environment && tracker.environment !== "sandbox") throw new SafepayError("Safepay returned a non-sandbox tracker");
  return token;
}

/** Short-lived Time-Based Token used to open hosted checkout. */
export async function createPassport(config: SafepayConfig) {
  const json = await call("/client/passport/v1/token", { method: "POST" }, config);
  const token = obj(json).data;
  if (typeof token !== "string" || token.length < 10) throw new SafepayError("Safepay did not return a checkout token");
  return token;
}

export function checkoutUrl(params: { tracker: string; tbt: string; redirectUrl: string; cancelUrl: string; customer?: string }) {
  const q = new URLSearchParams({ environment: "sandbox", tracker: params.tracker, tbt: params.tbt, source: "hosted",
    redirect_url: params.redirectUrl, cancel_url: params.cancelUrl });
  if (params.customer) q.set("user_id", params.customer);
  return `${SANDBOX_CHECKOUT}?${q.toString()}`;
}

export async function createTrialCustomer(config: SafepayConfig, contact: { first_name: string; last_name: string; email: string; phone_number: string; country: string }) {
  const result = await call("/user/customers/v1/", { method: "POST", body: { ...contact, is_guest: false } }, config);
  const token = obj(result.data).token;
  if (typeof token !== "string" || !/^cus_[A-Za-z0-9-]{8,100}$/.test(token)) throw new SafepayError("Safepay did not return a customer reference");
  return token;
}

/** Instrument mode performs account verification, not a purchase or capture. */
export async function createTrialInstrument(config: SafepayConfig, customer: string, organization: string) {
  const result = await call("/order/payments/v3/", { method: "POST", body: {
    merchant_api_key: config.apiKey, user: customer, intent: "CYBERSOURCE", mode: "instrument",
    currency: "PKR", is_account_verification: true, include_fees: false,
    metadata: { source: "zyro-trial-card", order_id: organization },
  } }, config);
  const tracker = obj(obj(result.data).tracker);
  if (typeof tracker.token !== "string" || !/^track_[A-Za-z0-9-]{8,100}$/.test(tracker.token)
    || tracker.environment !== "sandbox" || tracker.mode !== "instrument") throw new SafepayError("Safepay did not return a sandbox instrument session");
  return tracker.token;
}

/** Verify the stored instrument directly with Safepay, including the shopper and zero authorization. */
export async function verifyTrialInstrument(config: SafepayConfig, tracker: string, customer: string): Promise<{ status: "verified"; method: string } | { status: "pending" | "failed" }> {
  const result = await call(`/reporter/api/v1/payments/${encodeURIComponent(tracker)}`, { method: "GET" }, config);
  const data = obj(result.data), t = obj(data.tracker ?? data);
  const shopper = typeof t.customer === "string" ? t.customer : obj(t.customer).token;
  if (t.token !== tracker || t.environment !== "sandbox" || t.mode !== "instrument" || shopper !== customer) return { status: "failed" };
  if (["TRACKER_FAILED", "TRACKER_CANCELLED", "TRACKER_EXPIRED"].includes(String(t.state))) return { status: "failed" };
  if (!["TRACKER_ENDED", "TRACKER_AUTHORIZED"].includes(String(t.state))) return { status: "pending" };
  const attempts = Array.isArray(t.attempts) ? t.attempts.map(obj).filter(a => a.is_success === true) : [];
  const isZero = (a: Record<string, unknown>) => a.currency === "PKR" && (a.amount === 0 || a.amount === "0");
  const authTotals = [obj(obj(t.authorization).totals), ...attempts.map(a => obj(obj(a.authorization).totals))].filter(a => a.amount !== undefined);
  const quote = obj(obj(t.purchase_totals).quote_amount);
  const captures = [obj(obj(t.charge).amount), obj(obj(t.capture).totals), ...attempts.map(a => obj(obj(a.capture).totals))].filter(a => a.amount !== undefined);
  if (captures.some(a => !isZero(a)) || (authTotals.length ? authTotals.some(a => !isZero(a)) : !isZero(quote))) return { status: "failed" };
  // Confirm a reusable card exists in this shopper's wallet. Never store raw card details.
  const wallet = await call(`/user/customers/v1/${encodeURIComponent(customer)}/wallet/?limit=20&page=1`, { method: "GET" }, config);
  const methods = obj(wallet.data).wallet;
  const saved = (Array.isArray(methods) ? methods : []).map(obj).find(m => typeof m.token === "string" && /^pm_[A-Za-z0-9-]{8,100}$/.test(m.token) && m.is_deleted === false && m.customer === customer && (m.kind === 1 || m.kind === 2));
  if (!saved) return { status: "pending" };
  return { status: "verified", method: String(saved.token) };
}

export type TrackerState = { state: string | null; amountMinor: bigint | null; currency: string | null; environment: string | null };

/** Authoritative server-side status for a tracker (Safepay reporter API). */
export async function fetchTracker(config: SafepayConfig, tracker: string): Promise<TrackerState> {
  const json = await call(`/reporter/api/v1/payments/${encodeURIComponent(tracker)}`, { method: "GET" }, config);
  const data = obj(obj(json).data);
  const t = obj(data.tracker ?? data);
  const totals = obj(t.purchase_totals);
  const quote = obj(totals.quote_amount ?? totals.base_amount);
  const rawAmount = quote.amount ?? t.amount;
  const amountMinor = typeof rawAmount === "number" && Number.isSafeInteger(rawAmount) ? BigInt(rawAmount)
    : typeof rawAmount === "string" && /^\d{1,15}$/.test(rawAmount) ? BigInt(rawAmount) : null;
  const currency = typeof quote.currency === "string" ? quote.currency : typeof t.currency === "string" ? t.currency : null;
  return { state: typeof t.state === "string" ? t.state : null, amountMinor, currency, environment: typeof t.environment === "string" ? t.environment : null };
}

export { verifyWebhook } from "./webhook-signature";

export function trackerFromWebhook(body: unknown): { tracker: string | null; type: string | null; id: string | null } {
  const root = obj(body); const data = obj(root.data);
  const candidates = [obj(data.tracker).token, data.tracker, data.token, data.tracker_token, obj(obj(data.payment).tracker).token, root.tracker];
  const tracker = candidates.find((v): v is string => typeof v === "string" && /^track_[A-Za-z0-9-]{8,100}$/.test(v)) ?? null;
  const id = typeof root.id === "string" ? root.id : typeof root.token === "string" ? root.token : null;
  return { tracker, type: typeof root.type === "string" ? root.type.slice(0, 80) : null, id };
}

/** Sends a verified gateway result to the database using the server-held ingest secret. */
export async function ingest(event: {
  dedupe_key: string; source: "webhook" | "return" | "manual_check"; event_type?: string | null; tracker: string | null;
  signature_valid?: boolean; verified?: TrackerState | null;
}) {
  const config = getSupabaseConfig();
  const secret = process.env.ZYRO_BILLING_INGEST_SECRET?.trim();
  if (!config || !secret || secret.length < 32) return { outcome: null as string | null, error: "Billing ingest is not configured on the server." };
  const client = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc("billing_gateway_ingest", { p_secret: secret, p_event: {
    dedupe_key: event.dedupe_key, source: event.source, event_type: event.event_type ?? null, environment: "sandbox",
    tracker: event.tracker, signature_valid: event.signature_valid ?? null,
    verified_state: event.verified?.state ?? null,
    verified_amount_minor: event.verified?.amountMinor !== null && event.verified?.amountMinor !== undefined ? event.verified.amountMinor.toString() : null,
    verified_currency: event.verified?.currency ?? null,
  } });
  if (error) { console.error(`billing ingest failed: code=${error.code ?? "unknown"}`); return { outcome: null, error: "The payment result could not be recorded." }; }
  return { outcome: String(data), error: null };
}

/** Fetches authoritative tracker state and records it. Used by return URL, webhook and manual checks. */
export async function reconcile(tracker: string, source: "webhook" | "return" | "manual_check", extra: { signatureValid?: boolean; eventType?: string | null; eventId?: string | null } = {}) {
  const config = safepayConfig();
  if (!config) return { outcome: null, error: "Safepay sandbox credentials are not configured." };
  let verified: TrackerState | null = null;
  try { verified = await fetchTracker(config, tracker); }
  catch (e) { console.error(`safepay reporter failed: ${(e as Error).message}`); return { outcome: null, error: "Safepay sandbox could not confirm this payment yet." }; }
  if (verified.environment && verified.environment !== "sandbox") return { outcome: null, error: "Non-sandbox tracker rejected." };
  const dedupe = extra.eventId ? `${source}:${extra.eventId}` : `${source}:${tracker}:${verified.state ?? "unknown"}:${source === "webhook" ? "" : Date.now()}`;
  return ingest({ dedupe_key: dedupe.slice(0, 200), source, event_type: extra.eventType ?? null, tracker, signature_valid: extra.signatureValid, verified });
}
