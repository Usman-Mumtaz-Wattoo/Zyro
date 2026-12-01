import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Load dropdown options in bounded requests without truncating at the API row cap. */
export async function loadOptions(client: SupabaseClient, table: "categories" | "suppliers", organizationId: string) {
  const data: { id: string; name: string }[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = client.from(table).select("id,name").eq("organization_id", organizationId)
      .order("name").order("id").range(offset, offset + 499);
    if (table === "suppliers") query = query.eq("active", true);
    const result = await query;
    if (result.error) return { data: null, error: result.error };
    data.push(...result.data);
    if (result.data.length < 500) return { data, error: null };
  }
}
