"use client";
import { BrandLogo } from "@/components/brand-logo";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="auth-page"><section className="setup-card"><div className="zyro-auto"><BrandLogo /></div><h1>Something went wrong.</h1><p>We couldn’t load this workspace. Try again in a moment.</p><button className="button" onClick={reset}>Try again</button></section></main>;
}
