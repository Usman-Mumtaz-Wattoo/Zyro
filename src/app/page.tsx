import { Suspense } from "react";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { redirect } from "next/navigation";
import { InvitationBridge } from "@/features/platform/invitation-bridge";
import { SiteFooter } from "@/features/site/site-chrome";
import { publishedPricing } from "@/features/subscriptions/public-pricing";
import { PricingCards } from "@/features/subscriptions/pricing-cards";
import { JourneyEngine } from "./_landing/journey-engine";
import { LandingNav } from "./_landing/landing-nav";
import { WorkspaceGallery } from "./_landing/workspace-gallery";
import { workspaceScreenshots } from "./_landing/workspace-screenshots";
import { Hero, Rail, SceneAnalytics, SceneBranches, SceneFinale, SceneInventory, SceneMotion, ScenePos, SceneTeam } from "./_landing/scenes";
import styles from "./_landing/journey.module.css";

export const dynamic = "force-dynamic";

async function GallerySection() {
  const screenshots = await workspaceScreenshots();
  return screenshots.length >= 5 ? <WorkspaceGallery slides={screenshots} /> : null;
}

async function PricingSection({ configured }: { configured: boolean }) {
  const pricing = await publishedPricing();
  return pricing.plans.length ? <PricingCards plans={pricing.plans} configured={configured} />
    : <section id="pricing" className={styles.pricingFallback} aria-label="Plans and pricing"><h2>Plans &amp; pricing</h2><p>{pricing.error ? "Pricing is temporarily unavailable. Please try again later." : "Subscription plans are being prepared. Sign in to view your business account."}</p></section>;
}

/** Public landing page: one continuous, scroll-driven journey through ZYRO. All visuals live in ./_landing. */
export default async function Home({ searchParams }: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const { code } = await searchParams;
  // If Auth redirects to the configured Site URL, finish the exchange on the same origin.
  if (typeof code === "string" && code) {
    redirect(`/auth/callback?${new URLSearchParams({ code })}`);
  }
  const configured = Boolean(getSupabaseConfig());
  return <div className={styles.page} id="top">
    <InvitationBridge fromHome />
    <a className={styles.skip} href="#tour">Skip to the feature tour</a>
    <LandingNav configured={configured} />
    <Rail />
    <main className={styles.journey} data-journey>
      <Hero configured={configured} />
      <SceneMotion />
      <ScenePos />
      <SceneInventory />
      <SceneAnalytics />
      <SceneBranches />
      <SceneTeam />
      <Suspense fallback={null}><GallerySection /></Suspense>
      <Suspense fallback={<section id="pricing" className={styles.pricingFallback} aria-busy="true"><h2>Plans &amp; pricing</h2></section>}>
        <PricingSection configured={configured} />
      </Suspense>
      <SceneFinale configured={configured} />
    </main>
    <SiteFooter configured={configured} />
    <JourneyEngine />
  </div>;
}
