import { createHash } from "node:crypto";
import { ingest, reconcile, trackerFromWebhook, verifyWebhook } from "@/features/console/safepay";

export const dynamic = "force-dynamic";

// Events this endpoint acts on (documented Safepay webhook events). Anything else is acknowledged and ignored.
const HANDLED_EVENTS = new Set(["payment.succeeded", "payment.failed"]);
const MAX_BODY = 64 * 1024;

/**
 * Safepay SANDBOX webhook: POST /api/webhooks/safepay
 * 1. Signature: hex HMAC-SHA512 of the exact raw request body, keyed with the endpoint Shared Secret
 *    (SAFEPAY_SANDBOX_WEBHOOK_SECRET), compared in constant time against X-SFPY-SIGNATURE.
 *    The merchant Secret Key is never used here.
 * 2. Dedupe: the event id (evt_...) is the idempotency key inside billing_gateway_ingest.
 * 3. The webhook never activates anything by itself: the tracker state is re-fetched from Safepay's
 *    reporter API and amount/currency are matched before any subscription state changes.
 * A non-2xx response makes Safepay retry (it expects 200 within 10 seconds).
 */
export async function POST(request: Request) {
  const secret = process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET?.trim();
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) return Response.json({ error: "Payload too large" }, { status: 413 });
  const raw = await request.text(); // raw bytes as sent; never re-serialised before verifying
  if (raw.length > MAX_BODY) return Response.json({ error: "Payload too large" }, { status: 413 });

  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { /* handled below */ }
  const { tracker, type, id } = trackerFromWebhook(body);
  const digest = createHash("sha256").update(raw).digest("hex").slice(0, 40);

  if (!verifyWebhook(raw, request.headers.get("x-sfpy-signature"), secret)) {
    // Recorded for webhook-health monitoring only; no payment state changes.
    await ingest({ dedupe_key: `webhook:invalid:${digest}`, source: "webhook", event_type: type, tracker, signature_valid: false });
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (body === null) return Response.json({ error: "Invalid JSON" }, { status: 400 });
  if (!type || !HANDLED_EVENTS.has(type)) return Response.json({ received: true, ignored: "event type" });
  if (!tracker) return Response.json({ received: true, ignored: "no tracker" });

  const result = await reconcile(tracker, "webhook", { signatureValid: true, eventType: type, eventId: id ?? digest });
  // 5xx makes Safepay retry later; repeated deliveries are deduplicated by event id.
  if (result.error) return Response.json({ error: "Temporarily unable to confirm" }, { status: 503 });
  return Response.json({ received: true, outcome: result.outcome });
}
