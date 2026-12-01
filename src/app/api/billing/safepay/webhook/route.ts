import { createHash } from "node:crypto";
import { ingest, reconcile, trackerFromWebhook, verifyWebhook } from "@/features/console/safepay";

// Safepay SANDBOX webhook. The signature is verified (HMAC-SHA512, X-SFPY-SIGNATURE),
// then the authoritative tracker state is fetched from Safepay before anything changes.
export async function POST(request: Request) {
  const secret = process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET?.trim();
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 64 * 1024) return Response.json({ error: "Payload too large" }, { status: 413 });
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
  const { tracker, type, id } = trackerFromWebhook(body);
  const valid = verifyWebhook(raw, request.headers.get("x-sfpy-signature"), secret);
  const digest = createHash("sha256").update(raw).digest("hex").slice(0, 40);
  if (!valid) {
    // Recorded for webhook-health monitoring; no payment state changes.
    await ingest({ dedupe_key: `webhook:invalid:${digest}`, source: "webhook", event_type: type, tracker, signature_valid: false });
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!tracker) return Response.json({ received: true, ignored: "no tracker" });
  const result = await reconcile(tracker, "webhook", { signatureValid: true, eventType: type, eventId: id ?? digest });
  // A 5xx asks Safepay to retry later; duplicates are ignored idempotently by dedupe key.
  if (result.error) return Response.json({ error: "Temporarily unable to confirm" }, { status: 503 });
  return Response.json({ received: true, outcome: result.outcome });
}
