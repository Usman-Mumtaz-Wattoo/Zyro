import { BrandLogo } from "@/components/brand-logo";
import { requireUser } from "@/features/auth/require-user";
import { BusinessForm } from "@/features/onboarding/business-form";
import { redirect } from "next/navigation";
import { pricingIntent } from "@/features/subscriptions/pricing-intent";
import { publishedPricing } from "@/features/subscriptions/public-pricing";
import { cookies } from "next/headers";
export const metadata = { title: "Set up your business" };

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ plan?: string; interval?: string }> }) {
  const { client, user } = await requireUser();
  const { data, error } = await client.from("organization_memberships").select("organization_id").eq("user_id",user.id).eq("active",true).limit(1);
  if (error) throw new Error("Unable to check existing business membership");
  if (data?.length) redirect("/workspace/settings/subscription");
  const query = await searchParams;
  const stored = (await cookies()).get("zyro_pricing_intent")?.value;
  const [storedPlan, storedInterval] = stored?.split(":") ?? [];
  const selection = pricingIntent(query.plan ?? storedPlan, query.interval ?? storedInterval);
  const plan = selection?.plan;
  const available = plan ? (await publishedPricing()).plans.find(item => item.code === plan) : undefined;
  return <main className="auth-page"><section className="setup-card"><div className="zyro-auto"><BrandLogo /></div><h1>Your business starts here.</h1><p className="muted">Set up your business and its first location.</p>{plan && !available ? <p role="alert">That plan is no longer available. Choose a published plan from the homepage.</p> :
    <BusinessForm plan={available?.code ?? undefined} interval={selection?.interval ?? "monthly"} />}</section></main>;
}
