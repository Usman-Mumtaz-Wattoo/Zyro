import { NextResponse } from "next/server";
import { reconcile } from "@/features/console/safepay";
import { createClient } from "@/lib/supabase/server";

const TRACKER = /track_[A-Za-z0-9-]{8,100}/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Payer returns here from Safepay. The redirect itself proves nothing: the server asks Safepay for the
// tracker state and records only that result. Safepay may append its own parameters to the return URL in
// an unpredictable way, so the invoice, tracker and context are read leniently from the full URL, and the
// tracker is looked up from the signed-in owner's own invoice when the redirect does not carry one.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const raw = decodeURIComponent(url.search);
  const base = (process.env.SITE_URL?.trim().replace(/\/$/, "") || url.origin);
  const tenant = /ctx=tenant/.test(raw);
  const invoice = UUID.exec(url.searchParams.get("invoice") ?? "")?.[0] ?? UUID.exec(raw)?.[0] ?? "";
  const status = new URL("/billing/payment-status", base);
  if (invoice) status.searchParams.set("invoice", invoice);
  if (tenant) status.searchParams.set("ctx", "tenant");
  if (/cancelled=1/.test(raw)) { status.searchParams.set("result", "cancelled"); return NextResponse.redirect(status, 303); }
  let tracker = TRACKER.exec(url.searchParams.get("tracker") ?? url.searchParams.get("beacon") ?? "")?.[0] ?? TRACKER.exec(raw)?.[0] ?? "";
  if (!tracker && tenant && invoice) {
    const client = await createClient();
    const found = await client.rpc("tenant_latest_tracker", { p_invoice: invoice });
    tracker = typeof found.data === "string" ? found.data : "";
  }
  if (!tracker) { status.searchParams.set("result", "unknown"); return NextResponse.redirect(status, 303); }
  const result = await reconcile(tracker, "return");
  status.searchParams.set("result", result.error ? "pending" : result.outcome === "succeeded" || result.outcome === "already_settled" || result.outcome === "duplicate" ? "confirmed" : result.outcome === "failed" ? "failed" : "pending");
  return NextResponse.redirect(status, 303);
}
