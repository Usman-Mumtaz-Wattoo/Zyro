import type { SupabaseClient } from "@supabase/supabase-js";
import type { Group } from "./model";

/** One place that maps a report type to its RPC so the page and the CSV export cannot disagree. */
export function runReport(client: SupabaseClient, organizationId: string, group: Group, branch: string | null, from: string, to: string) {
  if (group === "tax") return client.rpc("report_tax", { p_organization_id: organizationId, p_branch_id: branch, p_from: from, p_to: to });
  return client.rpc("report_sales", { p_organization_id: organizationId, p_branch_id: branch, p_from: from, p_to: to, p_group: group });
}
