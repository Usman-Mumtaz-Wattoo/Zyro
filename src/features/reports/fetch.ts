import type { SupabaseClient } from "@supabase/supabase-js";
import type { Group } from "./model";

/** One place that maps a report type to its RPC so the page and the CSV export cannot disagree. */
export function runReport(client: SupabaseClient, organizationId: string, group: Group, branch: string | null, from: string, to: string) {
  if (group === "profit") return Promise.resolve(client.rpc("report_profit", { p_organization_id: organizationId, p_branch_id: branch, p_from: from, p_to: to }))
    .then(r => r.error ? { data: null, error: r.error } : { data: ((r.data as { rows?: unknown[] } | null)?.rows ?? []) as unknown[], error: null });
  if (group === "tax") return client.rpc("report_tax", { p_organization_id: organizationId, p_branch_id: branch, p_from: from, p_to: to });
  return client.rpc("report_sales", { p_organization_id: organizationId, p_branch_id: branch, p_from: from, p_to: to, p_group: group });
}
