"use client";
export default function BillingError({ reset }: { reset: () => void }) {
  return <main className="workspace workspace-panel"><section className="setup-card"><h1>Billing is temporarily unavailable</h1><p>We could not load your billing information. Please try again.</p><button className="button" onClick={reset}>Try again</button></section></main>;
}
