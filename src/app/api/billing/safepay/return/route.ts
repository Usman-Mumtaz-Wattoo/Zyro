import { NextResponse } from "next/server";
import { reconcile } from "@/features/console/safepay";

// Payer returns here from Safepay. The redirect itself proves nothing: the
// server asks Safepay for the tracker state and records only that result.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const tracker = url.searchParams.get("tracker") ?? url.searchParams.get("beacon") ?? "";
  const invoice = url.searchParams.get("invoice") ?? "";
  const base = (process.env.SITE_URL?.trim().replace(/\/$/, "") || url.origin);
  const status = new URL("/billing/payment-status", base);
  if (/^[0-9a-f-]{36}$/i.test(invoice)) status.searchParams.set("invoice", invoice);
  if (url.searchParams.get("ctx") === "tenant") status.searchParams.set("ctx", "tenant");
  if (url.searchParams.get("cancelled")) { status.searchParams.set("result", "cancelled"); return NextResponse.redirect(status, 303); }
  if (!/^track_[A-Za-z0-9-]{8,100}$/.test(tracker)) { status.searchParams.set("result", "unknown"); return NextResponse.redirect(status, 303); }
  const result = await reconcile(tracker, "return");
  status.searchParams.set("result", result.error ? "pending" : result.outcome === "succeeded" || result.outcome === "already_settled" || result.outcome === "duplicate" ? "confirmed" : result.outcome === "failed" ? "failed" : "pending");
  return NextResponse.redirect(status, 303);
}
