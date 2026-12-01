import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

export type PublicPlan = {
  id: string; code: string | null; name: string; description: string; currency: string;
  monthly_price_minor: number; yearly_price_minor: number; trial_days: number | null;
  recommended: boolean;
  features: { feature: string; limit: number | null }[];
};

export async function publishedPricing(): Promise<{ plans: PublicPlan[]; error: boolean }> {
  const config = getSupabaseConfig();
  if (!config) return { plans: [], error: true };
  const client = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc("published_pricing");
  if (error) {
    console.error(`Public pricing unavailable: code=${error.code ?? "unknown"}`);
    return { plans: [], error: true };
  }
  return { plans: Array.isArray(data) ? data as PublicPlan[] : [], error: false };
}
