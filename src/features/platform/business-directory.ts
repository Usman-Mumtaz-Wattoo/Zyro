import "server-only";
import { requireOwner } from "./access";

export type BusinessEntry = {
  id: string;
  name: string;
  currency: string;
  created_at: string;
  branches: number;
  staff: number;
  products: number;
  subscription_status: string | null;
  billing_interval: string | null;
  plan_name: string | null;
  branch_details: { id: string; name: string; active: boolean }[] | null;
  staff_roles: Record<string, number> | null;
};

export type BusinessDirectoryResult = {
  total: number;
  businesses: BusinessEntry[];
  error: string | null;
};

export function directoryRequest(search: string | undefined, page: string | undefined, id?: string) {
  const query = typeof search === "string" ? search.trim().slice(0, 100) : "";
  const currentPage = typeof page === "string" && /^[1-9]\d{0,2}$/.test(page) && Number(page) <= 501 ? Number(page) : 1;
  const organization = typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
  return { query, currentPage, organization, validId: id === undefined || organization !== null };
}

export async function readBusinessDirectory(search = "", page = 1, organization?: string): Promise<BusinessDirectoryResult> {
  const { client } = await requireOwner();
  const { data, error } = await client.rpc("platform_business_directory", {
    p_search: search, p_organization: organization ?? null, p_limit: organization ? 1 : 20,
    p_offset: organization ? 0 : (page - 1) * 20,
  });
  if (error) return {
    businesses: [], total: 0,
    error: ["PGRST202", "42883"].includes(error.code ?? "")
      ? "The business directory migration has not been deployed to this database."
      : "Business information could not be loaded. Please try again later.",
  };
  if (!data || !Array.isArray(data.businesses) || !Number.isSafeInteger(data.total) || data.total < 0) {
    return { businesses: [], total: 0, error: "The business directory returned an unexpected response." };
  }
  return { businesses: data.businesses as BusinessEntry[], total: data.total, error: null };
}
