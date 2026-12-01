import { getSupabaseConfig } from "@/lib/supabase/config";
import { InvitationBridge } from "@/features/platform/invitation-bridge";
import { SiteFooter } from "@/features/site/site-chrome";
import { publishedPricing } from "@/features/subscriptions/public-pricing";
import { PricingCards } from "@/features/subscriptions/pricing-cards";
import { JourneyEngine } from "./_landing/journey-engine";
import { LandingNav } from "./_landing/landing-nav";
import { Hero, Rail, SceneAnalytics, SceneBranches, SceneFinale, SceneInventory, SceneMotion, ScenePos, SceneTeam } from "./_landing/scenes";
import styles from "./_landing/journey.module.css";

export const dynamic = "force-dynamic";

/** Public landing page: one continuous, scroll-driven journey through ZYRO. All visuals live in ./_landing. */
export default async function Home() {
  const configured = Boolean(getSupabaseConfig());
  const pricing = await publishedPricing();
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
      {pricing.plans.length
        ? <PricingCards plans={pricing.plans} configured={configured} />
        : <section id="pricing" className={styles.pricingFallback} aria-label="Plans and pricing"><h2>Plans &amp; pricing</h2><p>{pricing.error ? "Pricing is temporarily unavailable. Please try again later." : "Subscription plans are being prepared. Sign in to view your business account."}</p></section>}
      <SceneFinale configured={configured} />
    </main>
    <SiteFooter configured={configured} />
    <JourneyEngine />
  </div>;
}
