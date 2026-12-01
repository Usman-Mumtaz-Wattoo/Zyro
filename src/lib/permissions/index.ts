export const roles = ["OWNER", "MANAGER", "CASHIER", "INVENTORY_MANAGER", "ACCOUNTANT"] as const;
export type Role = typeof roles[number];
export type Permission = "pos.sell" | "sales.read" | "sales.refund" | "catalog.write" | "inventory.write" | "reports.read" | "staff.write" | "settings.write" | "tax.write" | "staff.invite";
const grants: Record<Role, readonly Permission[]> = {
  OWNER: ["pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read", "staff.invite", "staff.write", "settings.write", "tax.write"],
  MANAGER: ["pos.sell", "sales.read", "sales.refund", "catalog.write", "inventory.write", "reports.read", "tax.write", "staff.invite"],
  CASHIER: ["pos.sell", "sales.read"],
  INVENTORY_MANAGER: ["catalog.write", "inventory.write"],
  ACCOUNTANT: ["sales.read", "reports.read"]
};
export function hasPermission(role: string, permission: Permission): boolean {
  return Object.hasOwn(grants, role) && grants[role as Role].includes(permission);
}

