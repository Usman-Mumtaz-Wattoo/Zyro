import "server-only";
import { requireOwner } from "./access";

export type ActivityEntry = {
  source: "platform" | "subscription" | "workspace" | "payment_report";
  event_id: string;
  event: string;
  actor_id: string | null;
  organization_id: string | null;
  organization_name: string | null;
  reference: string | null;
  created_at: string;
  details: Record<string, unknown> | null;
};

export function activityRequest(search?: string, page?: string) {
  return {
    search: typeof search === "string" ? search.trim().slice(0, 100) : "",
    page: typeof page === "string" && /^[1-9]\d{0,2}$/.test(page) && Number(page) <= 401 ? Number(page) : 1,
  };
}

export async function readPlatformActivity(search = "", page = 1): Promise<{
  activities: ActivityEntry[]; total: number; error: string | null;
}> {
  const { client } = await requireOwner();
  const { data, error } = await client.rpc("platform_activity", {
    p_search: search, p_limit: 25, p_offset: (page - 1) * 25,
  });
  if (error) return { activities: [], total: 0,
    error: ["42883", "PGRST202"].includes(error.code ?? "")
      ? "The platform activity migration is not available in this database."
      : "Activity could not be loaded. Please try again later." };
  if (!data || !Array.isArray(data.activities) || !Number.isSafeInteger(data.total) || data.total < 0) {
    return { activities: [], total: 0, error: "The activity service returned an unexpected response." };
  }
  return { activities: data.activities as ActivityEntry[], total: data.total, error: null };
}
