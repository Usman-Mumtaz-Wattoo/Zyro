import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Control Center administrator session boundary", () => {
  it("checks a live Auth session belonging to the signed-in user before accepting delegated roles", () => {
    const migration = readFileSync("supabase/migrations/20261201120000_platform_console_core.sql", "utf8");
    const permissionCheck = migration.match(/create function private\.platform_can\(p_permission text\)[\s\S]*?end\$\$;/i)?.[0];
    expect(permissionCheck).toBeDefined();
    expect(permissionCheck).toMatch(/s\.id::text\s*=\s*auth\.jwt\(\)->>'session_id'/);
    expect(permissionCheck).toMatch(/s\.user_id\s*=\s*auth\.uid\(\)/);
    expect(permissionCheck).toMatch(/s\.not_after\s+is\s+null\s+or\s+s\.not_after\s*>\s*now\(\)/);
    expect(permissionCheck).toMatch(/auth\.jwt\(\)->>'aal'/);
  });
});

describe("Monthly invoice quota", () => {
  it("locks the organization before checking the sale count", () => {
    const migration = readFileSync("supabase/migrations/20261201120100_platform_billing.sql", "utf8");
    const quota = migration.match(/create function private\.monthly_invoice_limit\(\)[\s\S]*?end\$\$;/i)?.[0];
    expect(quota).toBeDefined();
    expect(quota).toMatch(/from public\.organizations where id = new\.organization_id for update/);
    expect(quota!.indexOf("for update")).toBeLessThan(quota!.indexOf("select count(*) into used"));
  });
});
