import "server-only";
import { requireOwner } from "./access";

export type UserEntry = {
  id: string;
  email: string | null;
  created_at: string;
  email_confirmed: boolean;
  last_sign_in_at: string | null;
  platform_owner: boolean;
  active_businesses: number;
  memberships: {
    organization_id: string;
    organization_name: string;
    role: string;
    active: boolean;
    branches: { id: string; name: string }[];
  }[] | null;
};

export type UserDirectoryResult = { total: number; users: UserEntry[]; error: string | null };

export function userDirectoryRequest(search: string | undefined, page: string | undefined, id?: string) {
  const query = typeof search === "string" ? search.trim().slice(0, 100) : "";
  const currentPage = typeof page === "string" && /^[1-9]\d{0,2}$/.test(page) && Number(page) <= 501 ? Number(page) : 1;
  const user = typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
  return { query, currentPage, user, validId: id === undefined || user !== null };
}

export async function readUserDirectory(search = "", page = 1, user?: string): Promise<UserDirectoryResult> {
  const { client } = await requireOwner();
  const { data, error } = await client.rpc("platform_user_directory", {
    p_search: search, p_user: user ?? null, p_limit: user ? 1 : 20,
    p_offset: user ? 0 : (page - 1) * 20,
  });
  if (error) return {
    users: [], total: 0,
    error: ["PGRST202", "42883"].includes(error.code ?? "")
      ? "The user directory migration has not been deployed to this database."
      : "User information could not be loaded. Please try again later.",
  };
  if (!data || !Array.isArray(data.users) || !Number.isSafeInteger(data.total) || data.total < 0) {
    return { users: [], total: 0, error: "The user directory returned an unexpected response." };
  }
  return { users: data.users as UserEntry[], total: data.total, error: null };
}
