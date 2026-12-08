// Phase A: custom roles, role assignment, deactivation, tenant isolation and the append-only audit trail.
import { fresh } from "./lib.mjs";
import { people, seed } from "./phase-a.shared.mjs";

let passed = 0;
const check = (c, name) => { if (!c) throw new Error("FAILED: " + name); passed++; };
const p = people();
const db = await fresh();
const ctx = await seed(db, p);
let current = null;
const as = async (u) => { current = u; await ctx.as(u); };
const { orgA, orgB } = ctx;
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const denied = async (sql, args, name, code) => {
  try { await db.query(sql, args); } catch (e) { if (code && e.code !== code && !e.message.includes(code)) throw new Error(`${name}: wrong error ${e.code} ${e.message}`); passed++; return; }
  throw new Error(`FAILED (succeeded): ${name}`);
};
const can = async (user, org, key) => { const back = current; await ctx.as(user); const ok = (await one("select public.has_permission($1,$2) as ok", [org, key])).ok; await as(back); return ok; };

// --- custom roles -----------------------------------------------------------
await as(p.owner);
const catalog = await one("select public.list_roles($1) as r", [orgA]);
check(catalog.r.permissions.length >= 12 && catalog.r.system_roles.some(r => r.key === "SUPERVISOR"), "role catalog lists built-in roles");
const roleId = (await one("select public.save_custom_role($1,null,'Shift Lead','Runs the floor',array['pos.sell','sales.read','sales.refund']) as id", [orgA])).id;
await denied("select public.save_custom_role($1,null,'Escalator','x',array['staff.write'])", [orgA], "non-delegable permission rejected", "22023");
await denied("select public.save_custom_role($1,null,'Bogus','x',array['made.up'])", [orgA], "unknown permission rejected", "22023");
await denied("select public.save_custom_role($1,null,'cashier','x',array['pos.sell'])", [orgA], "reserved built-in name rejected", "22023");
await denied("select public.save_custom_role($1,null,'shift lead','x',array['pos.sell'])", [orgA], "duplicate role name rejected", "23505");

check(!(await can(p.custom, orgA, "sales.refund")), "custom role has no effect until assigned (CASHIER floor)");
await as(p.owner);
await db.query("select public.set_member_role($1,$2,null,$3)", [orgA, p.custom, roleId]);
check(await can(p.custom, orgA, "sales.refund"), "assigned custom role grants refund");
check(await can(p.custom, orgA, "pos.sell"), "assigned custom role grants pos.sell");
check(!(await can(p.custom, orgA, "inventory.write")), "custom role does not grant ungranted permission");
check(!(await can(p.custom, orgB, "pos.sell")), "custom role gives nothing in another organization");
await as(p.custom);
const access = (await one("select public.my_access($1) as a", [orgA])).a;
check(access.role_label === "Shift Lead" && access.permissions.includes("sales.refund"), "my_access reports custom role and permissions");
await denied("select public.save_custom_role($1,null,'Self promote','x',array['pos.sell'])", [orgA], "custom-role member cannot create roles", "42501");
await denied("select public.set_member_role($1,$2,'MANAGER',null)", [orgA, p.custom], "member cannot change roles", "42501");

// built-in templates
await as(p.owner);
await db.query("select public.set_member_role($1,$2,'SUPERVISOR',null)", [orgA, p.cashier]);
check(await can(p.cashier, orgA, "sales.refund") && !(await can(p.cashier, orgA, "catalog.write")), "built-in SUPERVISOR template grants refund only");
await db.query("select public.set_member_role($1,$2,'CASHIER',null)", [orgA, p.cashier]);
check(!(await can(p.cashier, orgA, "sales.refund")), "returning to CASHIER removes template grants");
await as(p.owner);
await denied("select public.set_member_role($1,$2,'OWNER',null)", [orgA, p.cashier], "cannot assign OWNER", "22023");
await denied("select public.set_member_role($1,$2,'MANAGER',null)", [orgA, p.owner], "cannot change own role", "22023");
await denied("select public.set_member_role($1,$2,'MANAGER',$3)", [orgA, p.cashier, roleId], "role key and custom role are exclusive", "22023");
check((await q("select 1 from public.organization_memberships where user_id=$1 and organization_id=$2 and role='OWNER'", [p.owner, orgA])).length === 1, "owner membership untouched");

// legacy upsert path resets stale pointers
await as(null);
await db.query("update public.organization_memberships set role='ACCOUNTANT' where organization_id=$1 and user_id=$2", [orgA, p.custom]);
const reset = await one("select role_key, custom_role_id from public.organization_memberships where organization_id=$1 and user_id=$2", [orgA, p.custom]);
check(reset.custom_role_id === null && reset.role_key === null, "legacy role update clears custom role pointer");
check(await can(p.custom, orgA, "reports.read") && !(await can(p.custom, orgA, "pos.sell")), "legacy role update takes effect immediately");
await as(p.owner);
await db.query("select public.set_member_role($1,$2,null,$3)", [orgA, p.custom, roleId]);

// --- deactivation -----------------------------------------------------------
await denied("select public.set_custom_role_active($1,$2,false)", [orgA, roleId], "cannot deactivate role with active members", "22023");
await db.query("select public.set_member_active($1,$2,false)", [orgA, p.custom]);
check(!(await can(p.custom, orgA, "pos.sell")), "inactive employee loses every permission");
await as(p.custom);
await denied("select public.my_access($1)", [orgA], "inactive employee has no access summary", "42501");
await as(p.owner);
await db.query("select public.set_custom_role_active($1,$2,false)", [orgA, roleId]);
await denied("select public.set_member_active($1,$2,true)", [orgA, p.custom], "plan staff limit still applies to reactivation", "Subscription limit reached");
await as(null);
await db.exec("update public.plan_features set limit_value=null where feature='staff'");
await as(p.owner);
await db.query("select public.set_member_active($1,$2,true)", [orgA, p.custom]);
check(!(await can(p.custom, orgA, "pos.sell")), "inactive custom role grants nothing");
await db.query("select public.set_custom_role_active($1,$2,true)", [orgA, roleId]);
check(await can(p.custom, orgA, "pos.sell"), "reactivated role grants again");
await denied("select public.set_member_active($1,$2,false)", [orgA, p.owner], "cannot deactivate self/owner", "22023");

// --- tenant isolation --------------------------------------------------------
await as(p.ownerB);
await denied("select public.set_member_role($1,$2,'MANAGER',null)", [orgA, p.cashier], "other owner cannot change roles", "42501");
await denied("select public.set_member_role($1,$2,'MANAGER',null)", [orgB, p.cashier], "user outside org is not a member", "22023");
await denied("select public.list_roles($1)", [orgA], "other owner cannot list roles", "42501");
await denied("select public.team_members($1)", [orgA], "other owner cannot list team", "42501");
check((await q("select * from public.organization_roles")).length === 0, "RLS hides other organization's roles");
const bRole = (await one("select public.save_custom_role($1,null,'Shift Lead','B copy',array['pos.sell']) as id", [orgB])).id;
await denied("select public.save_custom_role($1,$2,'Hijack','x',array['pos.sell'])", [orgB, roleId], "cannot edit another org's role by id", "22023");
await as(p.owner);
await denied("select public.set_member_role($1,$2,null,$3)", [orgA, p.cashier, bRole], "cannot assign a role from another org", "22023");
await as(p.outsider);
await denied("select public.team_members($1)", [orgA], "non-member cannot list team", "42501");
await as(p.manager);
await denied("select public.team_members($1)", [orgA], "manager cannot list team", "42501");
await as(p.owner);
const team = (await one("select public.team_members($1) as t", [orgA])).t;
check(team.length === 6 && team.every(m => m.email) && team.find(m => m.user_id === p.custom).role_label === "Shift Lead", "owner sees own team only, with emails and role labels");
check(!team.some(m => m.user_id === p.ownerB), "team excludes other organizations");

// --- audit ------------------------------------------------------------------
await as(p.owner);
const events = await q("select action, entity_type, previous_value, new_value, actor_role from public.audit_logs where action like 'role.%' or action like 'staff.%' order by id");
check(events.some(e => e.action === "role.created") && events.some(e => e.action === "staff.role_changed" && e.new_value.role === "SUPERVISOR" && e.previous_value.role === "CASHIER"), "role changes recorded with before/after");
check(events.some(e => e.action === "staff.deactivated") && events.every(e => e.actor_role === "OWNER"), "actor role recorded");
await as(p.cashier);
check((await q("select * from public.audit_logs")).length === 0, "cashier cannot read audit log");
await as(p.manager);
check((await q("select * from public.audit_logs")).length === 0, "manager cannot read audit log");
await as(p.ownerB);
check((await q("select * from public.audit_logs where organization_id=$1", [orgA])).length === 0, "other organization cannot read audit log");
await as(p.owner);
await denied("update public.audit_logs set action='x.y'", [], "authenticated cannot update audit", "42501");
await denied("delete from public.audit_logs", [], "authenticated cannot delete audit", "42501");
await denied("insert into public.audit_logs(organization_id,actor_id,action,entity_id) values ($1,$2,'a.b',$2)", [orgA, p.owner], "authenticated cannot insert audit directly", "42501");
await denied("select private.log_audit($1,null,'a.b','x',$1)", [orgA], "clients cannot call log_audit", "42501");
await as(null);
await denied("update public.audit_logs set action='x.y'", [], "even a privileged session cannot rewrite audit", "42501");
await denied("delete from public.audit_logs", [], "even a privileged session cannot delete audit", "42501");
await denied("truncate public.audit_logs", [], "even a privileged session cannot truncate audit", "42501");
const scrubbed = (await one(`select private.scrub_audit('{"name":"x","api_key":"abc","nested":{"Password":"p","ok":1},"list":[{"token":"t","v":2}]}'::jsonb) as s`)).s;
check(scrubbed.api_key === "[redacted]" && scrubbed.nested.Password === "[redacted]" && scrubbed.list[0].token === "[redacted]" && scrubbed.nested.ok === 1 && scrubbed.name === "x", "scrub removes credentials recursively");

// --- legacy audit insert pattern still works --------------------------------
await as(null);
await db.query("insert into public.audit_logs(organization_id,actor_id,action,entity_id) values ($1,$2,'legacy.check',$2)", [orgA, p.owner]);
check((await q("select 1 from public.audit_logs where action='legacy.check'")).length === 1, "legacy four-column audit inserts still work");

// The public acceptance screen gets only the details tied to a valid invite.
const inviteHash = "a".repeat(64);
const revokedHash = "b".repeat(64);
const expiredHash = "c".repeat(64);
await as(p.owner);
await one("select public.create_staff_invitation($1,'new@zyro.test','MANAGER',array[$2::uuid],$3)", [orgA, ctx.branchA, inviteHash]);
const revoked = await one("select public.create_staff_invitation($1,'revoked@zyro.test','CASHIER',array[$2::uuid],$3) as id", [orgA, ctx.branchA, revokedHash]);
await one("select public.revoke_staff_invitation($1,$2)", [orgA, revoked.id]);
await one("select public.create_staff_invitation($1,'expired@zyro.test','CASHIER',array[$2::uuid],$3)", [orgA, ctx.branchA, expiredHash]);
await as(null);
await db.query("update public.staff_invitations set expires_at=now()-interval '1 hour' where token_hash=$1", [expiredHash]);
await db.exec("set role anon");
const preview = async (hash) => (await one("select public.staff_invitation_preview($1) as info", [hash])).info;
const invited = await preview(inviteHash);
check(invited.email === "new@zyro.test" && invited.role === "MANAGER" && invited.existing_account === false && !invited.needs_password, "valid invite loads only recipient details and requires authentication for password setup");
check(await preview("d".repeat(64)) === null, "unknown invitation hash reveals nothing");
check(await preview(revokedHash) === null, "revoked invite cannot start setup");
check(await preview(expiredHash) === null, "expired invite cannot start setup");
await as(p.outsider);
await denied("select public.accept_staff_invitation($1)", [inviteHash], "a different confirmed email cannot claim the invite", "22023");
await as(null);
await db.query("insert into auth.users(id,email,email_confirmed_at) values (gen_random_uuid(),'new@zyro.test',now())");
const recipient = await one("select id from auth.users where email='new@zyro.test'");
await as(recipient.id);
check((await preview(inviteHash)).needs_password === true, "confirmed recipient can set a password after email verification");
check((await one("select public.accept_staff_invitation($1) as organization_id", [inviteHash])).organization_id === orgA, "matching confirmed recipient can accept");
check(await preview(inviteHash) === null, "accepted invite cannot be used again");

console.log(`team-access: ${passed} checks passed`);
await db.close();
