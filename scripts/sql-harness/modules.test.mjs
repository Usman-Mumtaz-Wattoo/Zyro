// Module slices built on the Phase A foundation. Each section is independent and uses one disposable database.
import { fresh } from "./lib.mjs";
import { people, seed } from "./phase-a.shared.mjs";

let passed = 0;
const check = (c, name) => { if (!c) throw new Error("FAILED: " + name); passed++; };
const p = people();
const db = await fresh();
const ctx = await seed(db, p);
const as = (u) => ctx.as(u);
const { orgA, orgB, branchA } = ctx;
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const denied = async (sql, args, name, code) => {
  try { await db.query(sql, args); } catch (e) { if (code && e.code !== code && !e.message.includes(code)) throw new Error(`${name}: wrong error ${e.code} ${e.message}`); passed++; return; }
  throw new Error(`FAILED (succeeded): ${name}`);
};

// ---- Audit viewer -----------------------------------------------------------
await as(p.owner);
await db.query("select public.save_custom_role($1,null,'Auditor','',array['reports.read'])", [orgA]);
await db.query("select public.set_member_role($1,$2,'SUPERVISOR',null)", [orgA, p.cashier]);
const all = (await one("select public.audit_events($1) as e", [orgA])).e;
check(all.length >= 2 && all[0].actor_email === "owner@zyro.test", "owner reads audit events with actor email");
check(all.every((e, i) => i === 0 || all[i - 1].id > e.id), "newest events first");
const roleOnly = (await one("select public.audit_events($1,'role.') as e", [orgA])).e;
check(roleOnly.length === 1 && roleOnly[0].action === "role.created", "action prefix filter");
check((await one("select public.audit_events($1,'%') as e", [orgA])).e.length === 0, "LIKE wildcards are treated literally");
check((await one("select public.audit_events($1,null,now()+interval '1 day') as e", [orgA])).e.length === 0, "from-date filter");
check((await one("select public.audit_events($1,null,null,now()-interval '1 day') as e", [orgA])).e.length === 0, "to-date filter");
check((await one("select jsonb_array_length(public.audit_events($1,null,null,null,1,1)) as n", [orgA])).n === 1, "pagination offset");
await denied("select public.audit_events($1,null,null,null,500,0)", [orgA], "oversized page rejected", "22023");
await denied("select public.audit_events($1,null,null,null,10,-1)", [orgA], "negative offset rejected", "22023");
for (const who of ["manager", "cashier", "inv", "acct", "outsider", "ownerB"]) {
  await as(p[who]);
  await denied("select public.audit_events($1)", [orgA], `${who} cannot read audit events`, "42501");
}
await as(p.ownerB);
check((await one("select public.audit_events($1) as e", [orgB])).e.every(e => e.actor_email === "ownerB@zyro.test"), "other business sees only its own events");
// branch scope: an event tied to a branch is hidden from members assigned to other branches
await as(null);
await db.exec("set session_replication_role = replica");
const branch2 = (await one("insert into public.branches(organization_id,name) values ($1,'Second') returning id", [orgA])).id;
await db.exec("set session_replication_role = origin");
await db.query("insert into public.audit_logs(organization_id,actor_id,action,entity_id,branch_id) values ($1,$2,'inventory.counted',$2,$3),($1,$2,'inventory.adjusted',$2,$4)", [orgA, p.owner, branch2, branchA]);
await db.query("insert into public.branch_memberships(organization_id,branch_id,user_id) values ($1,$2,$3)", [orgA, branchA, p.custom]);
await as(p.owner);
check((await one("select public.audit_events($1,'inventory.') as e", [orgA])).e.length === 2, "owner (all branches) sees every branch's events");
const auditor = (await one("select public.save_custom_role($1,null,'Branch auditor','',array['audit.read']) as id", [orgA])).id;
await db.query("select public.set_member_role($1,$2,null,$3)", [orgA, p.custom, auditor]);
await as(p.custom);
const scoped = (await one("select public.audit_events($1,'inventory.') as e", [orgA])).e;
check(scoped.length === 1 && scoped[0].action === "inventory.adjusted", "branch-assigned auditor sees only their branch's events");
check((await one("select public.audit_events($1,'role.') as e", [orgA])).e.length >= 1, "organization-wide events remain visible to the auditor");
await denied("update public.audit_logs set action='x.y'", [], "auditor cannot alter audit", "42501");

console.log(`modules: ${passed} checks passed`);
await db.close();
