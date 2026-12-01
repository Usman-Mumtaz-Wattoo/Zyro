import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { Period, Snapshot } from "./model";

export async function readAnalytics(client: Awaited<ReturnType<typeof createClient>>, organizationId: string, period: Period): Promise<Snapshot> {
  const { data, error } = await client.rpc("workspace_analytics", { p_org: organizationId, p_period: period });
  if (error || !data) throw new Error("Dashboard analytics are unavailable");
  return data as Snapshot;
}
