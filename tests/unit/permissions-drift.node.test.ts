import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { builtInGrants, can, hasPermission, permissionKeys } from "../../src/lib/permissions/index.ts";
import { pickBranch } from "../../src/lib/branch-select.ts";

const sql = fs.readFileSync(new URL("../../supabase/migrations/20261202100000_permission_architecture.sql", import.meta.url), "utf8");

// Later migrations may add permissions additively; each is listed here so the drift check covers it.
const extension = fs.readFileSync(new URL("../../supabase/migrations/20261202100600_finance_expenses.sql", import.meta.url), "utf8");
const extensionBlock = extension.slice(0, extension.indexOf("create table public.expense_categories"));

test("SQL permission catalog and TypeScript keys cannot drift", () => {
  const block = sql.slice(sql.indexOf("insert into public.permission_catalog"), sql.indexOf("-- Built-in roles."));
  const keys = [...(block + extensionBlock).matchAll(/^ \('([a-z.]+_?[a-z]*)','/gm)].map(m => m[1]).sort();
  assert.deepEqual(keys, [...permissionKeys].sort());
});

test("SQL built-in role grants and TypeScript grants cannot drift", () => {
  const block = sql.slice(sql.indexOf("insert into private.system_role_permissions"), sql.indexOf("create table public.organization_roles"));
  const seeded: Record<string, string[]> = {};
  for (const m of (block + extensionBlock).matchAll(/\('([A-Z_]+)','([a-z.]+_?[a-z]*)'\)/g)) (seeded[m[1]] ??= []).push(m[2]);
  assert.deepEqual(Object.keys(seeded).sort(), Object.keys(builtInGrants).sort());
  for (const role of Object.keys(builtInGrants)) assert.deepEqual([...seeded[role]].sort(), [...builtInGrants[role as keyof typeof builtInGrants]].sort(), role);
});

test("legacy roles keep their pre-expansion access", () => {
  // Frozen from the last has_permission definition before this change (20261124120000_subscription_foundation.sql).
  const legacy: Record<string, string[]> = {
    OWNER: ["pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read", "staff.write", "settings.write", "tax.write"],
    MANAGER: ["pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read", "tax.write"],
    CASHIER: ["pos.sell", "sales.read"],
    INVENTORY_MANAGER: ["catalog.write", "inventory.write"],
    ACCOUNTANT: ["sales.read", "reports.read"],
  };
  for (const [role, granted] of Object.entries(legacy)) {
    for (const key of ["pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read", "staff.write", "settings.write", "tax.write"] as const) {
      assert.equal(hasPermission(role, key), granted.includes(key), `${role} ${key}`);
    }
  }
  assert.equal(hasPermission("NOT_A_ROLE", "pos.sell"), false);
});

test("staff.write is never delegable and only the owner holds it", () => {
  assert.match(sql, /\('staff\.write',.*,false\)/);
  assert.deepEqual(Object.entries(builtInGrants).filter(([, g]) => g.includes("staff.write")).map(([r]) => r), ["OWNER"]);
});

test("can() accepts sets, arrays and alternatives", () => {
  assert.equal(can(new Set(["pos.sell"]), "pos.sell"), true);
  assert.equal(can(["sales.read"], "pos.sell"), false);
  assert.equal(can(["sales.read"], ["pos.sell", "sales.read"]), true);
});

test("active branch preference is only honoured for accessible branches", () => {
  const branches = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
  assert.equal(pickBranch(branches, "b")?.name, "B");
  assert.equal(pickBranch(branches, "other-tenant-branch"), null);
  assert.equal(pickBranch(branches, undefined), null);
  assert.equal(pickBranch([], "a"), null);
});
