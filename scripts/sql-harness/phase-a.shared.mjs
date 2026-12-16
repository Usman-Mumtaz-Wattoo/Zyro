// Shared fixtures for Phase A SQL checks. In-memory PGlite only; never a real project.
import crypto from "node:crypto";
export const uid = () => crypto.randomUUID();
export const LEGACY_KEYS = ["pos.sell","sales.read","sales.refund","catalog.write","inventory.write","reports.read","staff.write","settings.write","tax.write"];
export function people() {
  return { owner: uid(), manager: uid(), cashier: uid(), inv: uid(), acct: uid(), outsider: uid(), ownerB: uid(), custom: uid() };
}
export async function seed(db, p) {
  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values
   ${Object.entries(p).map(([k, v]) => `('${v}','${k}@zyro.test',now())`).join(",")};`);
  const as = async (user) => {
    await db.exec("reset role");
    if (!user) return;
    const claims = JSON.stringify({ sub: user, role: "authenticated", aal: "aal1", session_id: uid() });
    await db.exec(`set role authenticated; select set_config('request.jwt.claims','${claims}',false); select set_config('request.jwt.claim.sub','${user}',false);`);
  };
  await as(p.owner);
  const orgA = (await db.query("select public.create_business('Shop A','Main','starter') as id")).rows[0].id;
  await as(p.ownerB);
  const orgB = (await db.query("select public.create_business('Shop B','Main','starter') as id")).rows[0].id;
  await as(null);
  // Module fixtures model already activated tenants; the card-verification flow has its own tests.
  await db.query("select private.start_trial($1)", [orgA]);
  await db.query("select private.start_trial($1)", [orgB]);
  await db.exec("set session_replication_role = replica");
  for (const [k, role] of [["manager","MANAGER"],["cashier","CASHIER"],["inv","INVENTORY_MANAGER"],["acct","ACCOUNTANT"],["custom","CASHIER"]]) {
    await db.query("insert into public.organization_memberships(organization_id,user_id,role) values ($1,$2,$3)", [orgA, p[k], role]);
  }
  await db.exec("set session_replication_role = origin");
  const branchA = (await db.query("select id from public.branches where organization_id=$1", [orgA])).rows[0].id;
  return { as, orgA, orgB, branchA };
}
