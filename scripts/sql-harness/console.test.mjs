// Behavioural tests for the Control Center migrations, run against PGlite with
// every repository migration applied. Usage: npm run test:sql
import { fresh } from "./lib.mjs";
import crypto from "node:crypto";

// Regression tests for the prior Control Center release, including its historical Free behavior.
const db = await fresh({ before: "20261201120300_paid_catalog.sql" });
let passed = 0, failed = 0;
const ok = (name, cond, extra = "") => { if (cond) { passed++; } else { failed++; console.log("FAIL:", name, extra); } };
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const raw = async (sql, params = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows[0]; };
async function expectError(name, fn, code, re) {
  try { await fn(); ok(name, false, "expected error"); }
  catch (e) { ok(name, (!code || e.code === code) && (!re || re.test(e.message)), `${e.code} ${e.message}`); }
  finally { await db.exec("reset role"); }
}

const id = () => crypto.randomUUID();
const OWNER = id(), OWNER_SESSION = id(), T1 = id(), T2 = id(), T3 = id(), STAFF = id();
await db.exec(`
  insert into auth.users(id,email,email_confirmed_at) values
   ('${OWNER}','owner@zyro.test',now()), ('${T1}','alpha@biz.test',now()), ('${T2}','beta@biz.test',now()),
   ('${T3}','gamma@biz.test',now()), ('${STAFF}','staff@biz.test',now());
  insert into auth.sessions(id,user_id) values ('${OWNER_SESSION}','${OWNER}'), ('${id()}','${STAFF}'), ('${id()}','${STAFF}');
  insert into auth.mfa_factors(id,user_id,status,factor_type) values ('${id()}','${OWNER}','verified','totp');
  insert into private.platform_owner(user_id,email) values ('${OWNER}','owner@zyro.test');
`);

async function as(user, { aal = "aal2", session = null } = {}) {
  const claims = JSON.stringify({ sub: user, role: "authenticated", aal, session_id: session });
  await db.exec(`set role authenticated; select set_config('request.jwt.claims', '${claims}', false); select set_config('request.jwt.claim.sub', '${user ?? ""}', false);`);
}
async function asAnon() { await db.exec(`set role anon; select set_config('request.jwt.claims', '{"role":"anon"}', false); select set_config('request.jwt.claim.sub', '', false);`); }
const owner = () => as(OWNER, { session: OWNER_SESSION });
const reset = () => db.exec("reset role");

// Tenant businesses via the existing onboarding RPC.
async function business(user, name) { await as(user); const r = await one(`select public.create_business($1,'Main Branch') id`, [name]); await reset(); return r.id; }
const A = await business(T1, "Alpha Traders");
const B = await business(T2, "Beta Mart");

// ---- Authorization --------------------------------------------------------
await asAnon(); await expectError("anon denied overview", () => q(`select public.platform_overview('PKR')`), "42501");
await as(T1); await expectError("tenant denied overview", () => q(`select public.platform_overview('PKR')`), "42501");
await as(T1); await expectError("tenant denied suspend", () => q(`select public.platform_set_business_status($1,'SUSPENDED','abuse','Beta Mart')`, [B]), "42501");
await as(OWNER, { aal: "aal1", session: OWNER_SESSION }); await expectError("owner AAL1 denied", () => q(`select public.platform_overview('PKR')`), "42501");
await as(OWNER, { session: id() }); await expectError("owner stale session denied", () => q(`select public.platform_overview('PKR')`), "42501");
await as(T1); await expectError("tenant cannot read private tables", () => q(`select * from private.billing_invoices`), "42501");
await as(T1); await expectError("tenant cannot read settings helper", () => q(`select private.setting('tax','enabled')`), "42501");
await owner(); ok("owner overview ok", !!(await one(`select public.platform_overview('PKR') r`)).r); await reset();

// Delegated administrators must have their own live session, not just an AAL2 JWT.
const DELEGATED_SESSION = id();
await db.exec(`insert into auth.sessions(id,user_id) values ('${DELEGATED_SESSION}','${T1}');
  insert into auth.mfa_factors(id,user_id,status,factor_type) values ('${id()}','${T1}','verified','totp');
  insert into private.platform_admin_roles(user_id,role,active) values ('${T1}','ANALYST',true);`);
await as(T1, { session: id() });
await expectError("delegated role with absent session denied", () => q(`select public.platform_overview('PKR')`), "42501");
await as(T1, { aal: "aal1", session: DELEGATED_SESSION });
await expectError("delegated role at AAL1 denied", () => q(`select public.platform_overview('PKR')`), "42501");
await as(T1, { session: DELEGATED_SESSION });
ok("delegated role with live AAL2 session allowed", !!(await one(`select public.platform_overview('PKR') r`)).r);
await reset();
await db.exec(`update private.platform_admin_roles set active = false, revoked_at = now() where user_id = '${T1}'`);
await as(T1, { session: DELEGATED_SESSION });
await expectError("revoked delegated role denied", () => q(`select public.platform_overview('PKR')`), "42501");

// ---- Plans -----------------------------------------------------------------
await owner();
const FREE = (await one(`select public.platform_save_plan(null,$1) id`, [{ name: "Free", code: "free", plan_type: "FREE", currency: "PKR", active: true,
  features: { pos: { enabled: true }, catalog: { enabled: true }, branches: { enabled: true, limit: 1 }, staff: { enabled: true, limit: 3 }, products: { enabled: true, limit: 100 } } }])).id;
const STARTER = (await one(`select public.platform_save_plan(null,$1) id`, [{ name: "Starter", code: "starter", plan_type: "PAID", monthly_price_minor: 300000, yearly_price_minor: 3000000,
  currency: "PKR", active: true, features: { pos: { enabled: true }, catalog: { enabled: true }, inventory: { enabled: true }, branches: { enabled: true, limit: 2 } } }])).id;
const PRO = (await one(`select public.platform_save_plan(null,$1) id`, [{ name: "Professional", code: "professional", plan_type: "PAID", monthly_price_minor: 900000,
  yearly_price_minor: 9000000, currency: "PKR", active: true, features: { pos: { enabled: true }, catalog: { enabled: true }, inventory: { enabled: true }, multi_branch: { enabled: true } } }])).id;
const ENT = (await one(`select public.platform_save_plan(null,$1) id`, [{ name: "Enterprise", code: "enterprise", plan_type: "PAID", custom_pricing: true, currency: "PKR", active: true, features: { pos: { enabled: true } } }])).id;
ok("free plan zero prices", (await one(`select monthly_price_minor m, yearly_price_minor y from public.subscription_plans where id=$1`, [FREE])).m == 0);
ok("custom plan null prices", (await one(`select monthly_price_minor m from public.subscription_plans where id=$1`, [ENT])).m === null);
await expectError("duplicate plan code rejected", () => q(`select public.platform_save_plan(null,$1)`, [{ name: "X", code: "starter", plan_type: "PAID" }]), "23505");
await owner(); await expectError("unknown feature rejected", () => q(`select public.platform_save_plan(null,$1)`, [{ name: "X", plan_type: "PAID", features: { teleport: { enabled: true } } }]), "22023");
await owner();
await q(`select public.platform_save_plan($1,$2)`, [STARTER, { name: "Starter", code: "starter", plan_type: "PAID", monthly_price_minor: 350000, yearly_price_minor: 3500000, currency: "PKR", active: true,
  features: { pos: { enabled: true }, catalog: { enabled: true }, inventory: { enabled: true }, branches: { enabled: true, limit: 2 } } }]);
const catalog = (await one(`select public.platform_plan_catalog() c`)).c;
ok("price history recorded", catalog.find(p => p.id === STARTER).price_history.length === 2);
const DUP = (await one(`select public.platform_duplicate_plan($1) id`, [PRO])).id;
ok("duplicate is hidden + inactive", (await one(`select active, visibility from public.subscription_plans where id=$1`, [DUP])).visibility === "HIDDEN");
await q(`select public.platform_archive_plan($1,true)`, [DUP]);
ok("archived plan inactive", (await one(`select active from public.subscription_plans where id=$1`, [DUP])).active === false);
await q(`select public.configure_trial(14,$1,true)`, [STARTER]);
await reset();

// ---- Trials ----------------------------------------------------------------
const C = await business(T3, "Gamma Foods");
let sub = await one(`select * from public.organization_subscriptions where organization_id=$1`, [C]);
ok("new business auto-trial", sub?.status === "TRIALING");
ok("trial price snapshot", Number(sub.price_minor) === 350000);
await owner();
const end1 = (await one(`select public.platform_extend_trial($1,5,'Customer onboarding call') e`, [C])).e;
ok("trial extended", new Date(end1) > new Date(sub.trial_end));
await expectError("extension cap enforced", () => q(`select public.platform_extend_trial($1,30,'Too long')`, [C]), "22023", /limited/);
await owner(); await expectError("extension needs reason", () => q(`select public.platform_extend_trial($1,1,'')`, [C]), "22023");

// ---- Upgrade trial → paid via verified offline payment -----------------------
await owner();
const change = (await one(`select public.platform_change_subscription_plan($1,$2,'MONTHLY','IMMEDIATE','Customer upgraded') r`, [C, PRO])).r;
ok("trial upgrade pending payment", change.result === "pending_payment" && change.draft_invoice_id);
sub = await one(`select * from public.organization_subscriptions where organization_id=$1`, [C]);
ok("trial still active while unpaid", sub.status === "TRIALING" && sub.pending_plan_id === PRO);
const num = (await one(`select public.platform_invoice_action($1,'ISSUE') r`, [change.draft_invoice_id])).r.number;
ok("invoice number format", /^ZY-\d{4}-000001$/.test(num), num);
let inv = (await one(`select public.platform_invoice_detail($1) d`, [change.draft_invoice_id])).d;
ok("invoice total = plan price", Number(inv.total_minor) === 900000 && inv.status === "ISSUED");
await expectError("offline payment requires confirmation", () => q(`select public.platform_record_offline_payment($1,900000,'BANK_TRANSFER','HBL-REF-1',now(),'wrong')`, [inv.id]), "22023");
await owner();
await expectError("overpayment rejected", () => q(`select public.platform_record_offline_payment($1,900001,'BANK_TRANSFER','HBL-REF-1',now(),$2)`, [inv.id, num]), "22023");
await owner();
const pay = (await one(`select public.platform_record_offline_payment($1,900000,'BANK_TRANSFER','HBL-REF-1',now(),$2) r`, [inv.id, num])).r;
ok("paid invoice activates subscription", pay.outcome === "subscription_activated", JSON.stringify(pay));
sub = await one(`select * from public.organization_subscriptions where organization_id=$1`, [C]);
ok("subscription now ACTIVE PRO", sub.status === "ACTIVE" && sub.plan_id === PRO && sub.pending_plan_id === null && Number(sub.price_minor) === 900000);
ok("MRR NEW recorded", Number((await raw(`select sum(delta_minor) s from private.mrr_movements where organization_id=$1 and kind='NEW'`, [C])).s) === 900000);
await owner();
await expectError("duplicate offline reference", async () => {
  const i2 = (await one(`select public.platform_create_invoice($1,$2) id`, [C, { kind: "MANUAL", lines: [{ description: "Setup", quantity: 1, unit_minor: 1000 }] }])).id;
  const n2 = (await one(`select public.platform_invoice_action($1,'ISSUE') r`, [i2])).r.number;
  await q(`select public.platform_record_offline_payment($1,1000,'BANK_TRANSFER','hbl-ref-1',now(),$2)`, [i2, n2]);
}, "23505");

// ---- Immutability, void, credit notes ---------------------------------------
await expectError("issued invoice immutable", () => q(`update private.billing_invoices set total_minor=1 where id=$1`, [inv.id]), "42501");
await expectError("issued lines locked", () => q(`update private.billing_invoice_lines set amount_minor=1 where invoice_id=$1`, [inv.id]), "42501");
await owner();
await expectError("paid invoice cannot be voided", () => q(`select public.platform_invoice_action($1,'VOID','mistake')`, [inv.id]), "22023");
await owner();
const manual = (await one(`select public.platform_create_invoice($1,$2) id`, [A, { kind: "MANUAL", lines: [{ description: "Data migration", quantity: 2, unit_minor: 25000 }] }])).id;
const mnum = (await one(`select public.platform_invoice_action($1,'ISSUE') r`, [manual])).r.number;
ok("sequential numbering", /-00000[23]$/.test(mnum), mnum);
const cn = (await one(`select public.platform_issue_credit_note($1,50000,'Goodwill waiver') n`, [manual])).n;
ok("credit note settles invoice", (await raw(`select status from private.billing_invoices where id=$1`, [manual])).status === "PAID" && /^CN-/.test(cn));
await reset();

// ---- Downgrade, pause/resume, cancel at period end, billing cycle ------------
await owner();
const down = (await one(`select public.platform_change_subscription_plan($1,$2,'MONTHLY','IMMEDIATE','Budget cut') r`, [C, STARTER])).r;
ok("downgrade applied without proration invoice", down.result === "applied" && down.draft_invoice_id === null);
ok("contraction recorded", (await raw(`select count(*) n from private.mrr_movements where organization_id=$1 and kind='CONTRACTION'`, [C])).n == 1);
await q(`select public.platform_subscription_action($1,'PAUSE','Seasonal closure')`, [C]);
ok("paused => not entitled", (await raw(`select private.entitled($1,'pos') e`, [C])).e === false);
ok("pause churns MRR", Number((await raw(`select private.mrr_at(now(),'PKR') m`)).m) === 0);
await q(`select public.platform_subscription_action($1,'RESUME','Reopened')`, [C]);
ok("resume reactivates MRR", (await raw(`select kind from private.mrr_movements where organization_id=$1 order by id desc limit 1`, [C])).kind === "REACTIVATION");
await q(`select public.platform_subscription_action($1,'CANCEL_AT_PERIOD_END','Moving to competitor')`, [C]);
await reset();
await db.exec(`update public.organization_subscriptions set period_start=now()-interval '40 days', period_end=now()-interval '1 day' where organization_id='${C}'`);
await owner();
const cycle = (await one(`select public.platform_run_billing_cycle() r`)).r;
ok("cycle cancels at period end", cycle.cancelled_at_period_end === 1, JSON.stringify(cycle));
ok("cancelled subscription", (await one(`select status from public.organization_subscriptions where organization_id=$1`, [C])).status === "CANCELLED");
await expectError("reactivate after period end needs payment", () => q(`select public.platform_subscription_action($1,'REACTIVATE','Came back')`, [C]), "22023", /renewal invoice/);

// ---- Sandbox payment ingestion ---------------------------------------------
await owner();
await q(`select public.platform_change_subscription_plan($1,$2,'FREE','IMMEDIATE','Free tier')`, [A, FREE]);
ok("free assignment", (await one(`select status, billing_interval from public.organization_subscriptions where organization_id=$1`, [A])).billing_interval === "FREE");
const testInv = (await one(`select public.platform_create_invoice($1,$2) id`, [A, { kind: "ACTIVATION", plan_id: STARTER, interval: "MONTHLY", test_mode: true }])).id;
const tnum = (await one(`select public.platform_invoice_action($1,'ISSUE') r`, [testInv])).r.number;
ok("test invoice numbering separate", /^TEST-ZY-\d{4}-000001$/.test(tnum), tnum);
await expectError("sandbox refuses real invoice", () => q(`select public.platform_start_gateway_payment($1,'track_abcdef12-3456','SANDBOX')`, [manual]), "22023");
await owner(); await expectError("live environment refused", () => q(`select public.platform_start_gateway_payment($1,'track_abcdef12-3456','LIVE')`, [testInv]), "42501");
await owner();
const payId = (await one(`select public.platform_start_gateway_payment($1,'track_11111111-2222','SANDBOX') id`, [testInv])).id;
const secret = crypto.randomBytes(32).toString("hex");
await q(`select public.platform_set_ingest_key($1)`, [crypto.createHash("sha256").update(secret).digest("hex")]);
await asAnon(); await expectError("ingest wrong secret", () => q(`select public.billing_gateway_ingest($1,$2)`, ["x".repeat(40), { dedupe_key: "evt-000001" }]), "42501");
await asAnon();
const bad = (await one(`select public.billing_gateway_ingest($1,$2) r`, [secret, { dedupe_key: "evt-bad-sig", source: "webhook", environment: "sandbox", tracker: "track_11111111-2222", signature_valid: false, verified_state: "TRACKER_ENDED", verified_amount_minor: 350000, verified_currency: "PKR" }])).r;
ok("invalid signature ignored", bad === "signature_invalid");
const evt = { dedupe_key: "evt-good-0001", source: "webhook", event_type: "payment.succeeded", environment: "sandbox", tracker: "track_11111111-2222", signature_valid: true, verified_state: "TRACKER_ENDED", verified_amount_minor: 350000, verified_currency: "PKR" };
const good = (await one(`select public.billing_gateway_ingest($1,$2) r`, [secret, evt])).r;
const dup = (await one(`select public.billing_gateway_ingest($1,$2) r`, [secret, evt])).r;
await reset();
ok("sandbox payment succeeded", good === "succeeded", good);
ok("webhook replay idempotent", dup === "duplicate", dup);
ok("test invoice paid", (await raw(`select status from private.billing_invoices where id=$1`, [testInv])).status === "PAID");
ok("test payment does not change subscription", (await one(`select billing_interval from public.organization_subscriptions where organization_id=$1`, [A])).billing_interval === "FREE");
await asAnon();
const late = (await one(`select public.billing_gateway_ingest($1,$2) r`, [secret, { ...evt, dedupe_key: "evt-good-0002" }])).r;
await reset();
ok("already settled", late === "already_settled");
await owner(); await expectError("gateway refund not supported", () => q(`select public.platform_record_refund($1,100,'test refund',null)`, [payId]), "22023", /sandbox/);

// ---- Business suspension, maintenance, registrations -----------------------
await owner();
await expectError("suspend requires typed name", () => q(`select public.platform_set_business_status($1,'SUSPENDED','Chargeback fraud','Beta')`, [B]), "22023");
await owner(); await q(`select public.platform_set_business_status($1,'SUSPENDED','Chargeback fraud','Beta Mart')`, [B]); await reset();
await as(T2);
ok("suspended: no selling", (await one(`select public.has_permission($1,'pos.sell') p`, [B])).p === false);
ok("suspended: history readable", (await one(`select public.has_permission($1,'sales.read') p`, [B])).p === true);
await reset();
ok("suspension preserves data", (await one(`select count(*) n from public.organizations where id=$1`, [B])).n == 1);
await owner(); await q(`select public.platform_set_business_status($1,'ACTIVE','Resolved with bank','')`, [B]); await reset();
await as(T2); ok("reactivated: selling", (await one(`select public.has_permission($1,'pos.sell') p`, [B])).p === true); await reset();
await owner();
await q(`select public.platform_settings_save('operations',$1,'Planned upgrade')`, [{ maintenance_mode: true, registrations_enabled: false, maintenance_message: "Back soon" }]);
await expectError("secrets refused in settings", () => q(`select public.platform_settings_save('email',$1)`, [{ smtp_password: "x" }]), "22023");
await reset();
await as(T1); ok("maintenance blocks writes", (await one(`select public.has_permission($1,'catalog.write') p`, [A])).p === false); await reset();
ok("public status reflects maintenance", (await one(`select public.platform_public_status() s`)).s.maintenance === true);
await expectError("registrations disabled", () => business(STAFF, "Delta Shop"), "42501");
await owner(); await q(`select public.platform_settings_save('operations',$1)`, [{ maintenance_mode: false, registrations_enabled: true, maintenance_message: "" }]); await reset();

// ---- Users ------------------------------------------------------------------
await owner();
await expectError("owner cannot be suspended", () => q(`select public.platform_set_user_status($1,'SUSPENDED','test')`, [OWNER]), "22023");
await owner();
const revoked = (await one(`select public.platform_revoke_user_sessions($1,'Lost device') n`, [STAFF])).n;
ok("sessions revoked", revoked === 2);
await q(`select public.platform_set_user_status($1,'SUSPENDED','Policy violation')`, [STAFF]);
await reset();
ok("auth ban applied", (await raw(`select banned_until > now() b from auth.users where id=$1`, [STAFF])).b === true);

// ---- Audit append-only -----------------------------------------------------
await expectError("audit update blocked", () => q(`update private.platform_admin_events set event='x'`), "42501");
await expectError("audit delete blocked", () => q(`delete from private.platform_admin_events`), "42501");

// ---- Monthly invoice entitlement --------------------------------------------
await owner();
await q(`select public.platform_save_plan($1,$2)`, [FREE, { name: "Free", code: "free", plan_type: "FREE", currency: "PKR", active: true, features: { pos: { enabled: true }, monthly_invoices: { enabled: true, limit: 0 } } }]);
await reset();
const branchA = (await one(`select id from public.branches where organization_id=$1 limit 1`, [A])).id;
await expectError("monthly invoice limit enforced", () => q(`insert into public.sales(organization_id,branch_id,cashier_id,idempotency_key,invoice_number,payment_method,subtotal_minor,discount_minor,taxable_minor,tax_basis_points,tax_minor,invoice_charge_minor,total_minor)
  values ($1,$2,$3,gen_random_uuid(),1,'cash',0,0,0,0,0,0,0)`, [A, branchA, T1]), "42501", /Monthly invoice limit/);

// ---- Read models -----------------------------------------------------------
await owner();
const biz = (await one(`select public.platform_businesses($1,'name',false,20,0) r`, [{}])).r;
ok("businesses list", biz.total === 3 && biz.rows[0].name === "Alpha Traders", JSON.stringify(biz.rows.map(r => r.name)));
ok("businesses filter by status", (await one(`select public.platform_businesses($1,null,true,20,0) r`, [{ billing: "FREE" }])).r.total === 1);
ok("business detail", (await one(`select public.platform_business_detail($1) d`, [C])).d.invoices.length >= 1);
const users = (await one(`select public.platform_users($1,'email',false,20,0) r`, [{ status: "SUSPENDED" }])).r;
ok("users filter suspended", users.total === 1 && users.rows[0].email === "staff@biz.test");
ok("user detail", (await one(`select public.platform_user_detail($1) d`, [T1])).d.memberships.length === 1);
const subs = (await one(`select public.platform_subscriptions($1,'business',false,20,0) r`, [{}])).r;
ok("subscriptions list", subs.total === 2 && subs.summary.cancelled === 1, JSON.stringify(subs.summary));
ok("invoices list excludes test", (await one(`select public.platform_invoices($1,20,0) r`, [{}])).r.rows.every(r => !r.test_mode));
ok("payments summary sandbox separated", (await one(`select public.platform_payments($1,20,0) r`, [{}])).r.summary.sandbox_amount.PKR == 350000);
ok("payment detail events", (await one(`select public.platform_payment_detail($1) d`, [payId])).d.gateway_events.length === 3);
ok("gateway status", (await one(`select public.platform_gateway_status() s`)).s.ingest_key_configured === true);
const ov = (await one(`select public.platform_overview('PKR') r`)).r;
ok("overview kpis", ov.kpis.total_businesses.value === 3 && ov.distribution["Free"] === 1, JSON.stringify(ov.distribution));
const series = (await one(`select public.platform_revenue_series(current_date-30, current_date, 'week', 'PKR') r`)).r;
ok("revenue series excludes sandbox from collected", series.reduce((s, b) => s + Number(b.collected), 0) === 900000 + 1000 * 0 && series.reduce((s, b) => s + Number(b.sandbox), 0) === 350000,
  JSON.stringify(series.map(b => [b.collected, b.sandbox])));
const ra = (await one(`select public.platform_revenue_analytics(current_date-30, current_date, 'PKR') r`)).r;
ok("revenue analytics movement balances", Number(ra.movement.starting_mrr) + Number(ra.movement.new) + Number(ra.movement.reactivation) + Number(ra.movement.baseline)
  + Number(ra.movement.expansion) + Number(ra.movement.contraction) + Number(ra.movement.churn) === Number(ra.movement.ending_mrr), JSON.stringify(ra.movement));
ok("search finds invoice", (await one(`select public.platform_search($1) r`, [num.toLowerCase()])).r.some(x => x.type === "invoice"));
ok("search finds business", (await one(`select public.platform_search('gamma') r`)).r.some(x => x.type === "business"));
const notes = (await one(`select public.platform_notifications() r`)).r;
ok("notifications unread", notes.unread > 0);
await q(`select public.platform_notifications_mark(null,true)`);
ok("mark all read", (await one(`select public.platform_notifications() r`)).r.unread === 0);
const audit = (await one(`select public.platform_audit($1,25,0) r`, [{ category: "financial" }])).r;
ok("audit financial filter", audit.total > 0 && audit.rows.every(r => /^(payment|invoice|coupon|billing)/.test(r.event)), JSON.stringify(audit.rows.map(r => r.event)));
ok("audit has reasons", (await one(`select public.platform_audit($1,25,0) r`, [{ search: "business.suspended" }])).r.rows[0].reason === "Chargeback fraud");
ok("trial overview", (await one(`select public.platform_trial_overview() r`)).r.extensions === 1);

// ---- Coupons ---------------------------------------------------------------
await (one(`select public.platform_save_coupon(null,$1) id`, [{ code: "LAUNCH20", kind: "PERCENT", percent_bps: 2000, duration: "REPEATING", duration_cycles: 2, applies_to_interval: "ANY", max_redemptions: 1 }])).id;
await q(`select public.platform_apply_coupon($1,'launch20','Launch promo')`, [B]);
await expectError("coupon redemption cap", () => q(`select public.platform_apply_coupon($1,'LAUNCH20','again')`, [A]), "22023", /limit/);
await owner();
const ci = (await one(`select public.platform_create_invoice($1,$2) id`, [B, { kind: "ACTIVATION", plan_id: STARTER, interval: "MONTHLY" }])).id;
const cd = (await one(`select public.platform_invoice_detail($1) d`, [ci])).d;
ok("coupon discount applied", Number(cd.discount_minor) === 70000 && Number(cd.total_minor) === 280000, `${cd.discount_minor} ${cd.total_minor}`);
await q(`select public.platform_settings_save('tax',$1)`, [{ enabled: true, label: "Sales tax", rate_bps: 1600, inclusive: false }]);
await q(`select public.platform_invoice_action($1,'ISSUE')`, [ci]);
const taxed = (await one(`select public.platform_invoice_detail($1) d`, [ci])).d;
ok("tax computed on issue", Number(taxed.tax_minor) === 44800 && Number(taxed.total_minor) === 324800, `${taxed.tax_minor} ${taxed.total_minor}`);
await reset();


console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
