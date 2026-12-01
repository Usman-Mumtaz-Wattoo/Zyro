// The database (public.permission_catalog + private.system_role_permissions) is the
// authority for access. These static grants mirror the built-in roles for UI defaults
// and are checked against the SQL seed by tests/unit/permissions-drift.node.test.ts.
export const roles = ["OWNER", "MANAGER", "CASHIER", "INVENTORY_MANAGER", "ACCOUNTANT"] as const;
export type Role = typeof roles[number];
export const templateRoles = ["SUPERVISOR", "PURCHASING_OFFICER"] as const;
export type BuiltInRoleKey = Role | typeof templateRoles[number];
export const permissionKeys = [
  "pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read",
  "profits.view", "audit.read", "staff.invite", "staff.write", "settings.write", "tax.write", "finance.write",
] as const;
export type Permission = typeof permissionKeys[number];

export const builtInGrants: Readonly<Record<BuiltInRoleKey, readonly Permission[]>> = {
  OWNER: ["pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read", "staff.write", "staff.invite", "settings.write", "tax.write", "audit.read", "profits.view", "finance.write"],
  MANAGER: ["pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read", "tax.write", "staff.invite", "profits.view", "finance.write"],
  CASHIER: ["pos.sell", "sales.read"],
  INVENTORY_MANAGER: ["catalog.write", "inventory.write", "profits.view"],
  ACCOUNTANT: ["sales.read", "reports.read", "profits.view", "finance.write"],
  SUPERVISOR: ["pos.sell", "sales.read", "sales.refund", "reports.read"],
  PURCHASING_OFFICER: ["inventory.write", "profits.view"],
};

/** Static check for a built-in role. Custom roles must use `can` with the permissions the server resolved. */
export function hasPermission(role: string, permission: Permission): boolean {
  return Object.hasOwn(builtInGrants, role) && builtInGrants[role as BuiltInRoleKey].includes(permission);
}

type PermissionSet = ReadonlySet<string> | readonly string[];
const has = (set: PermissionSet, key: string) => Array.isArray(set) ? set.includes(key) : (set as ReadonlySet<string>).has(key);
/** Check against the effective permissions resolved by the database for the signed-in member. */
export function can(permissions: PermissionSet, permission: Permission | readonly Permission[]): boolean {
  return typeof permission === "string" ? has(permissions, permission) : permission.some(item => has(permissions, item));
}
