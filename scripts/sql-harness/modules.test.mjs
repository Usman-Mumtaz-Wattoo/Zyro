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

// ---- Register sessions & cash --------------------------------------------------
await as(p.owner);
const kA = rk();
const reg = (await one("select public.open_register($1,$2,100000,$3) as id", [orgA, branchA, kA])).id;
check((await one("select public.open_register($1,$2,100000,$3) as id", [orgA, branchA, kA])).id === reg, "register open is idempotent on the request key");
await denied("select public.open_register($1,$2,5000,$3)", [orgA, branchA, rk()], "one open register per cashier and branch", "22023");
await denied("select public.open_register($1,$2,-1,$3)", [orgA, branchA, rk()], "negative float rejected", "22023");
await as(p.inv);
await denied("select public.open_register($1,$2,0,$3)", [orgA, branchA, rk()], "role without pos.sell cannot open a register", "42501");
await as(p.ownerB);
await denied("select public.close_register($1,$2,0,null)", [orgA, reg], "other business cannot close", "42501");
await as(null);
let invNo = 9000;
const sale = async (method, total, cashier = p.owner, at = null) => db.query(
  "insert into public.sales(organization_id,branch_id,cashier_id,idempotency_key,invoice_number,payment_method,subtotal_minor,discount_minor,taxable_minor,tax_basis_points,tax_minor,invoice_charge_minor,total_minor,created_at) values ($1,$2,$3,gen_random_uuid(),$4,$5,$6,0,$6,0,0,0,$6,coalesce($7::timestamptz,now()))",
  [orgA, branchA, cashier, invNo++, method, total, at]);
await sale("cash", 250000); await sale("card", 999999); await sale("cash", 50000, p.manager);
await as(p.owner);
await db.query("select public.record_cash_movement($1,$2,'cash_in',10000,'Change top-up',$3)", [orgA, reg, rk()]);
const outKey = rk();
await db.query("select public.record_cash_movement($1,$2,'cash_out',20000,'Bank deposit',$3)", [orgA, reg, outKey]);
await db.query("select public.record_cash_movement($1,$2,'cash_out',20000,'Bank deposit',$3)", [orgA, reg, outKey]);
check(Number((await one("select count(*) c from public.cash_movements where session_id=$1", [reg])).c) === 2, "cash movement retry does not duplicate");
await denied("select public.record_cash_movement($1,$2,'cash_out',99999999,'Too much',$3)", [orgA, reg, rk()], "cash out cannot exceed expected drawer cash", "22023");
await denied("select public.record_cash_movement($1,$2,'cash_out',100,'ab',$3)", [orgA, reg, rk()], "movement needs a reason", "22023");
await as(p.manager);
await denied("select public.record_cash_movement($1,$2,'cash_in',100,'Not my drawer',$3)", [orgA, reg, rk()], "only the opener can record movements", "22023");
await as(p.owner);
const ov1 = (await one("select public.register_overview($1,null,'open') as o", [orgA])).o.find(r => r.id === reg);
check(Number(ov1.detail.expected_cash_minor) === 100000 + 250000 + 10000 - 20000 && Number(ov1.detail.cash_sales_minor) === 250000, "expected cash = float + own cash sales + in - out (card and others' sales excluded)");
await denied("select public.close_register($1,$2,-5,null)", [orgA, reg], "counted cash must be valid", "22023");
await as(p.cashier);
await denied("select public.close_register($1,$2,340000,null)", [orgA, reg], "a different cashier cannot close it", "22023");
await as(p.owner);
const closed = (await one("select public.close_register($1,$2,339000,'Short by 10') as r", [orgA, reg])).r;
check(Number(closed.expected_cash_minor) === 340000 && Number(closed.variance_minor) === -1000, "closing records expected cash and variance");
await denied("select public.close_register($1,$2,339000,null)", [orgA, reg], "cannot close twice", "22023");
await denied("select public.record_cash_movement($1,$2,'cash_in',100,'After close',$3)", [orgA, reg, rk()], "closed register takes no movements", "22023");
await as(null);
await sale("cash", 77700);
await denied("update public.register_sessions set counted_cash_minor = 1 where id = '" + reg + "'", [], "closed register is immutable", "42501");
await denied("delete from public.cash_movements where session_id = '" + reg + "'", [], "cash movements cannot be deleted", "42501");
check(Number((await one("select expected_cash_minor from public.register_sessions where id=$1", [reg])).expected_cash_minor) === 340000, "later sales do not change a closed session");
await as(p.cashier);
check((await one("select public.register_overview($1) as o", [orgA])).o.length === 0, "a cashier-level viewer sees only their own sessions");
await as(p.acct);
check((await one("select public.register_overview($1,null,'closed') as o", [orgA])).o.length >= 0, "reports.read can use the overview");
await as(p.owner);
check((await q("select action from public.audit_logs where starts_with(action,'register.') order by created_at,id")).map(r => r.action).join() === "register.opened,register.cash_in,register.cash_out,register.closed", "register lifecycle audited");

// ---- Reports ---------------------------------------------------------------------
await as(p.owner);
const rep = async (group, branch = null) => (await one("select public.report_sales($1,$2,$3::date - 1,$3::date,$4) as r", [orgA, branch, today, group])).r;
const byDay = await rep("day");
const todayRow = byDay.find(r => r.label === today);
check(todayRow && Number(todayRow.orders) === 4 && Number(todayRow.total_minor) === 250000 + 999999 + 50000 + 77700, "day report totals today's completed sales");
check(byDay.length === 2 && Number(byDay.find(r => r.label !== today).orders) === 0, "days without sales appear as zero rows");
const byPay = await rep("payment");
check(byPay.length === 2 && Number(byPay.find(r => r.label === "cash").total_minor) === 250000 + 50000 + 77700, "payment report splits cash and card");
check((await rep("cashier")).length === 2, "cashier report lists each seller");
check(Array.isArray(await rep("product")), "product report runs");
await denied("select public.report_sales($1,null,$2::date,$2::date,'bogus')", [orgA, today], "unknown grouping rejected", "22023");
await denied("select public.report_sales($1,null,$2::date - 400,$2::date,'day')", [orgA, today], "range over a year rejected", "22023");
await denied("select public.report_sales($1,null,$2::date,$2::date - 1,'day')", [orgA, today], "reversed range rejected", "22023");
await as(p.inv);
await denied("select public.report_sales($1,null,$2::date,$2::date,'day')", [orgA, today], "role without reports.read denied", "42501");
await as(p.ownerB);
await denied("select public.report_sales($1,null,$2::date,$2::date,'day')", [orgA, today], "other business denied", "42501");
await denied("select public.report_sales($1,$2,$3::date,$3::date,'day')", [orgB, branchA, today], "foreign branch rejected in own org", "42501");

// ---- Alerts -------------------------------------------------------------------------
await as(p.owner);
const alerts = async (u) => { await as(u); return (await one("select public.business_alerts($1) as a", [orgA])).a; };
let al = await alerts(p.owner);
check(al.some(a => a.kind === "out_of_stock") && al.some(a => a.kind === "low_stock" || a.kind === "out_of_stock"), "owner sees stock alerts derived from inventory");
check(!al.some(a => a.kind === "register_open_long"), "no stale-register alert for a register that is closed");
await as(null);
await db.query("insert into public.register_sessions(organization_id,branch_id,opened_by,opened_at,opening_float_minor,request_key) values ($1,$2,$3,now() - interval '20 hours',0,gen_random_uuid())", [orgA, branchA, p.manager]);
await db.query("insert into public.register_sessions(organization_id,branch_id,opened_by,opened_at,opening_float_minor,request_key,status,closed_by,closed_at,counted_cash_minor,expected_cash_minor,variance_minor) values ($1,$2,$3,now() - interval '30 hours',0,gen_random_uuid(),'closed',$3,now() - interval '29 hours',0,0,0)", [orgA, branchA, p.owner]);
al = await alerts(p.owner);
check(al.filter(a => a.kind === "register_open_long").length === 1 && al.find(a => a.kind === "register_open_long").title.startsWith("1 register"), "open register older than 12h alerts once; closed ones do not");
al = await alerts(p.inv);
check(al.every(a => ["out_of_stock","low_stock","stale_purchase_drafts","stale_stock_counts"].includes(a.kind)), "inventory manager gets no register alerts");
await as(p.ownerB);
check((await one("select public.business_alerts($1) as a", [orgB])).a.every(a => a.kind !== "register_open_long"), "alerts never include another business's data");
await denied("select public.business_alerts($1)", [orgA], "non-member cannot read another business's alerts", "42501");

// ---- Branch management ---------------------------------------------------------------
await as(p.owner);
await as(null);
await db.exec("update public.plan_features set limit_value=null where feature='branches'");
await as(p.owner);
const b3 = (await one("select public.create_branch($1,'North Outlet','Lahore','0300-111') as id", [orgA])).id;
await denied("select public.create_branch($1,'north outlet',null,null)", [orgA], "duplicate branch name rejected", "23505");
await denied("select public.create_branch($1,'x',null,null)", [orgA], "branch name length enforced", "22023");
await as(p.manager);
await denied("select public.create_branch($1,'Manager Branch',null,null)", [orgA], "manager cannot create branches", "42501");
await denied("select public.branch_overview($1)", [orgA], "manager cannot open branch admin", "42501");
await as(p.ownerB);
await denied("select public.update_branch($1,$2,'Hijack',null,null,true)", [orgA, b3], "other business cannot edit branch", "42501");
await as(p.owner);
await db.query("select public.update_branch($1,$2,'North Outlet 2','Lahore Cantt','0300-222',true)", [orgA, b3]);
check((await one("select name,address from public.branches where id=$1", [b3])).address === "Lahore Cantt", "branch details updated");
await denied("select public.update_branch($1,$2,'Main',null,null,true)", [orgA, b3], "rename onto an existing branch rejected", "23505");
await denied("select public.update_branch($1,$2,'Main',null,null,false)", [orgA, branchA], "cannot deactivate a branch with an open register", "22023");
await db.query("select public.set_member_branches($1,$2,$3)", [orgA, p.manager, [b3]]);
check((await q("select branch_id from public.branch_memberships where user_id=$1 and organization_id=$2", [p.manager, orgA])).length === 1, "assignment replaced, not appended");
await db.query("select public.set_member_branches($1,$2,$3)", [orgA, p.manager, [b3, branchA, b3]]);
check((await q("select branch_id from public.branch_memberships where user_id=$1 and organization_id=$2", [p.manager, orgA])).length === 2, "duplicate ids collapse");
await denied("select public.set_member_branches($1,$2,$3)", [orgA, p.manager, []], "must keep at least one branch", "22023");
await denied("select public.set_member_branches($1,$2,$3)", [orgA, p.owner, [b3]], "owner cannot be restricted", "22023");
await denied("select public.set_member_branches($1,$2,$3)", [orgA, p.manager, [crypto.randomUUID()]], "unknown branch rejected", "22023");
await as(p.ownerB);
await denied("select public.set_member_branches($1,$2,$3)", [orgA, p.manager, [b3]], "other business cannot assign branches", "42501");
await as(p.owner);
await db.query("select public.update_branch($1,$2,'North Outlet 2',null,null,false)", [orgA, b3]);
await as(null);
check((await one("select active from public.branches where id=$1", [b3])).active === false, "branch with no open work can be deactivated");
await as(p.owner);
check((await q("select 1 from public.branches where id=$1", [b3])).length === 0, "a deactivated branch disappears from tenant queries");
const bo = (await one("select public.branch_overview($1) as o", [orgA])).o;
check(bo.branches.length >= 3 && bo.members.some(m => m.is_owner) && bo.branches.find(b => b.id === branchA).open_registers >= 1, "overview lists branches, members and open registers");
await as(null);
check((await q("select action from public.audit_logs where starts_with(action,'branch.') order by created_at,id")).map(r => r.action).join() === "branch.created,branch.updated,branch.deactivated", "branch changes audited");
await db.close();
console.log(`modules: ${passed} checks passed`);
