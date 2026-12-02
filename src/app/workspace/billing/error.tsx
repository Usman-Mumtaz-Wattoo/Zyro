"use client";
export default function BillingError({ reset }: { error: Error; reset: () => void }) {
  return <main className="workspace workspace-panel"><h1>Billing is unavailable</h1><p className="muted">We couldn&apos;t load your billing details. Please try again.</p><button className="button" type="button" onClick={reset}>Try again</button></main>;
}
