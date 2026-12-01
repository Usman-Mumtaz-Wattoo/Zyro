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


// ---- Inventory control --------------------------------------------------------
await as(p.owner);
const product = async (sku, qty, cost = 5000) => (await one("select public.create_product_with_stock($1,$2,$3,null,null,'goods',10000,$4,$5,$6,'Opening stock') as id", [orgA, "Item " + sku, sku, cost, branchA, qty])).id;
const prodA = await product("SKU-A", 10), prodB = await product("SKU-B", 0), prodC = await product("SKU-C", 3);
const overview = async (user, ...args) => { await as(user); return (await one("select public.inventory_overview($1,$2,$3,$4) as o", [orgA, args[0] === undefined ? branchA : args[0], args[1] ?? null, args[2] ?? null])).o; };
let ov = await overview(p.owner);
check(ov.summary.lines === 3 && ov.summary.units === 13 && ov.summary.out === 1 && ov.summary.low === 1, "overview summary: lines, units, low and out of stock");
check(ov.summary.valuation_minor === 13 * 5000 && ov.rows[0].status !== "ok", "owner sees valuation; attention items sorted first");
check((await overview(p.owner, branchA, "sku-a")).rows.length === 1, "search is case-insensitive");
check((await overview(p.owner, branchA, null, "out")).rows.length === 1 && (await overview(p.owner, branchA, "%")).rows.length === 0, "status filter and literal wildcard search");
ov = await overview(p.cashier).catch(e => e);
check(ov.code === "42501", "cashier cannot view inventory overview");
await as(null);
await db.query("insert into public.branch_memberships(organization_id,branch_id,user_id) values ($1,$2,$3)", [orgA, branchA, p.acct]);
ov = await overview(p.acct);
check(ov.costs_visible === true && ov.summary.valuation_minor === 65000, "accountant (reports.read + profits.view) sees valuation");
await as(p.ownerB);
await denied("select public.inventory_overview($1)", [orgA], "other business cannot read inventory", "42501");
await denied("select public.start_stock_count($1,$2,'Hijack')", [orgA, branchA], "other business cannot start a count", "42501");

await as(p.owner);
const count = (await one("select public.start_stock_count($1,$2,'Monthly count') as id", [orgA, branchA])).id;
await denied("select public.start_stock_count($1,$2,'Second count')", [orgA, branchA], "only one open count per branch", "22023");
let detail = (await one("select public.stock_count_detail($1,$2) as d", [orgA, count])).d;
check(detail.total_lines === 3 && detail.counted_lines === 0 && detail.lines.every(l => l.counted_qty === null), "count snapshots every stocked product");
await denied("select public.apply_stock_count($1,$2)", [orgA, count], "cannot apply an empty count", "22023");
await denied("select public.save_stock_count_lines($1,$2,'[{\"product_id\":\"" + prodA + "\",\"counted_qty\":-1}]'::jsonb)", [orgA, count], "negative quantity rejected", "22023");
await db.query("select public.save_stock_count_lines($1,$2,$3::jsonb)", [orgA, count, JSON.stringify([{ product_id: prodA, counted_qty: 8 }, { product_id: prodB, counted_qty: 0 }, { product_id: prodC, counted_qty: 5 }])]);
// a sale-like movement happens while counting: variance must be relative to the snapshot
await db.query("select public.adjust_stock($1,$2,$3,-1,'Sold during count',gen_random_uuid())", [orgA, branchA, prodA]);
await as(p.cashier);
await denied("select public.apply_stock_count($1,$2)", [orgA, count], "cashier cannot apply a count", "42501");
await denied("select public.save_stock_count_lines($1,$2,'[]'::jsonb)", [orgA, count], "cashier cannot edit a count", "42501");
await as(p.owner);
const applied = (await one("select public.apply_stock_count($1,$2) as r", [orgA, count])).r;
check(applied.counted_lines === 3 && applied.adjusted_lines === 2 && applied.net_units === 0, "apply adjusts only lines with variance (-2 and +2)");
const stock = async (id) => Number((await q("select quantity from public.inventory where branch_id=$1 and product_id=$2", [branchA, id]))[0]?.quantity ?? 0);
check(await stock(prodA) === 7 && await stock(prodC) === 5 && await stock(prodB) === 0, "stock = snapshot variance applied on top of later movements");
check((await q("select 1 from public.inventory_movements where reason like 'Stock count:%'")).length === 2, "adjustments recorded in the movement ledger with a reason");
await denied("select public.apply_stock_count($1,$2)", [orgA, count], "a count cannot be applied twice", "22023");
check((await one("select status from public.stock_counts where id=$1", [count])).status === "applied", "count closed after apply");
const again = (await one("select public.start_stock_count($1,$2,'Next count') as id", [orgA, branchA])).id;
await db.query("select public.cancel_stock_count($1,$2)", [orgA, again]);
await denied("select public.save_stock_count_lines($1,$2,'[]'::jsonb)", [orgA, again], "cancelled count is read-only", "22023");
check((await q("select action from public.audit_logs where starts_with(action,'inventory.count_') order by created_at, id")).map(r => r.action).join() === "inventory.count_started,inventory.count_applied,inventory.count_started,inventory.count_cancelled", "count lifecycle audited");
await as(p.ownerB);
check((await q("select * from public.stock_counts")).length === 0 && (await q("select * from public.stock_count_lines")).length === 0, "RLS hides counts from other businesses");


// ---- Suppliers -----------------------------------------------------------------
await as(p.owner);
const sup1 = (await one("select public.save_supplier($1,'Alpha Traders','0300','a@x.pk','Lahore') as id", [orgA])).id;
const sup2 = (await one("select public.save_supplier($1,'Beta Supplies',null,null,null) as id", [orgA])).id;
await db.query("select public.update_supplier($1,$2,'Alpha Traders Ltd','0300-1','A@X.PK','Lahore','Ali','1234567-8',30,'Net 30',true)", [orgA, sup1]);
const s1 = await one("select name,email,contact_person,payment_terms_days from public.suppliers where id=$1", [sup1]);
check(s1.name === "Alpha Traders Ltd" && s1.email === "a@x.pk" && s1.contact_person === "Ali" && s1.payment_terms_days === 30, "supplier profile updated and email normalised");
await denied("select public.update_supplier($1,$2,'alpha traders ltd',null,null,null,null,null,null,null,true)", [orgA, sup2], "duplicate active name rejected", "23505");
await denied("select public.update_supplier($1,$2,'Beta',null,'not-an-email',null,null,null,null,null,true)", [orgA, sup2], "invalid email rejected", "22023");
await denied("select public.update_supplier($1,$2,'Beta',null,null,null,null,null,400,null,true)", [orgA, sup2], "payment terms bounded", "22023");
await as(p.cashier);
await denied("select public.update_supplier($1,$2,'Hack',null,null,null,null,null,null,null,true)", [orgA, sup1], "cashier cannot edit suppliers", "42501");
await denied("select public.supplier_directory($1)", [orgA], "cashier cannot list suppliers", "42501");
await as(p.ownerB);
await denied("select public.update_supplier($1,$2,'Hack',null,null,null,null,null,null,null,true)", [orgA, sup1], "other business cannot edit suppliers", "42501");
await as(p.owner);
await db.query("select public.update_supplier($1,$2,'Beta Supplies',null,null,null,null,null,null,null,false)", [orgA, sup2]);
check((await one("select public.supplier_directory($1,null,'inactive') as d", [orgA])).d.length === 1, "inactive filter lists deactivated supplier");
const dirAll = (await one("select public.supplier_directory($1,'alpha') as d", [orgA])).d;
check(dirAll.length === 1 && dirAll[0].received_orders === 0 && Number(dirAll[0].received_minor) === 0, "directory search and zero totals for new supplier");
check((await one("select public.supplier_directory($1,'%') as d", [orgA])).d.length === 0, "wildcard search is literal");
check((await q("select action from public.audit_logs where starts_with(action,'supplier.') order by created_at,id")).map(r => r.action).join() === "supplier.created,supplier.created,supplier.updated,supplier.deactivated", "supplier changes audited");

// ---- Finance & expenses ---------------------------------------------------------
await as(p.owner);
const today = (await one("select (now() at time zone 'Asia/Karachi')::date::text as d")).d;
const rk = () => crypto.randomUUID();
const key1 = rk();
const exp1 = (await one("select public.record_expense($1,$2,'Rent',5000000,$3::date,'Landlord','bank','R-1','Dec rent',$4) as id", [orgA, branchA, today, key1])).id;
check((await one("select public.record_expense($1,$2,'rent',5000000,$3::date,'Landlord','bank','R-1','Dec rent',$4) as id", [orgA, branchA, today, key1])).id === exp1, "same request key returns the same expense (no duplicate)");
check(Number((await one("select count(*) c from public.expenses where organization_id=$1", [orgA])).c) === 1, "idempotent retry creates one row");
const exp2 = (await one("select public.record_expense($1,$2,' RENT ',100000,$3::date,null,'cash',null,null,$4) as id", [orgA, branchA, today, rk()])).id;
check(Number((await one("select count(*) c from public.expense_categories where organization_id=$1", [orgA])).c) === 1, "categories are case-insensitive and reused");
await denied("select public.record_expense($1,$2,'Rent',0,$3::date,null,'cash',null,null,$4)", [orgA, branchA, today, rk()], "zero amount rejected", "22023");
await denied("select public.record_expense($1,$2,'Rent',100,'2999-01-01'::date,null,'cash',null,null,$3)", [orgA, branchA, rk()], "future date rejected", "22023");
await denied("select public.record_expense($1,$2,'Rent',100,$3::date,null,'crypto',null,null,$4)", [orgA, branchA, today, rk()], "invalid method rejected", "22023");
await as(p.cashier);
await denied("select public.record_expense($1,$2,'Rent',100,$3::date,null,'cash',null,null,$4)", [orgA, branchA, today, rk()], "supervisor without finance.write cannot record expenses", "42501");
await as(p.inv);
await denied("select public.expense_list($1)", [orgA], "inventory manager (no reports/finance) cannot list expenses", "42501");
await as(p.ownerB);
await denied("select public.void_expense($1,$2,'not mine')", [orgA, exp1], "other business cannot void", "42501");
await denied("select public.finance_summary($1)", [orgA], "other business cannot read summary", "42501");
await as(p.acct);
check((await one("select public.expense_list($1) as l", [orgA])).l.length === 2, "accountant (reports.read) can read the expense list");
await as(null);
await denied("update public.expenses set amount_minor = 1 where id = '" + exp1 + "'", [], "posted expense amount is immutable", "42501");
await denied("delete from public.expenses where id = '" + exp1 + "'", [], "expenses cannot be deleted", "42501");
await as(p.owner);
await denied("select public.void_expense($1,$2,'x')", [orgA, exp2], "void needs a reason", "22023");
await db.query("select public.void_expense($1,$2,'Entered twice')", [orgA, exp2]);
await denied("select public.void_expense($1,$2,'again please')", [orgA, exp2], "cannot void twice", "22023");
const fs1 = (await one("select public.finance_summary($1,null,$2::date,$2::date) as s", [orgA, today])).s;
check(Number(fs1.expenses_minor) === 5000000 && fs1.by_category.length === 1 && Number(fs1.net_before_cogs_minor) === -5000000, "summary excludes voided expenses; net shown with profits.view");
await as(p.acct);
check((await one("select public.finance_summary($1) as s", [orgA])).s.net_before_cogs_minor !== null, "accountant with profits.view sees net");
await as(p.owner);
check((await q("select action from public.audit_logs where starts_with(action,'expense.') order by created_at,id")).map(r => r.action).join() === "expense.recorded,expense.recorded,expense.voided", "expense actions audited (retry not double-logged)");
await db.close();
console.log(`modules: ${passed} checks passed`);
