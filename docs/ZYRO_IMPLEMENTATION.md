# ZYRO Expansion - Implementation Log

This is the single living document for the expansion. Sections 1-3 are the original audit and plan; section 0 tracks progress.

Date: 2026-12-02. Nothing in the app or database was changed to produce this document.


## 0. Progress and rules in force

**Database policy (owner decision, 2026-12-02):** no staging project, nothing applied to the live database by Claude. Every change is an additive migration in `supabase/migrations/`, verified in the local PGlite harness, and left ready for the owner to apply to the main project after explicit approval.

**Baseline:** git commit `be5c25b` (secrets, env files, `tests.zip` and certificates excluded; `.gitignore` extended). Pre-existing failures that are NOT caused by the expansion: 5 stale SQL fixtures (`permanent_free`, `refund_rounding`, `subscriptions`, `tax_configuration`, `workspace_analytics`). They predate the migrations `20261119112625` (tax mapping correction), the paid catalog and later; they were left untouched.

**Invoice-charge question (resolved):** the SQL default of PKR 1 existed only in the foundation migration. `20261119112625_correct_tax_authority_mapping` set the default to 0, reset existing rows to 0 and moved the charge under FBR. The TypeScript estimate default of 0 therefore matches the current SQL. No change was made to the tax engine.

### Phase A - Foundation: complete (pending apply)
| Item | Result |
|---|---|
| Permission source of truth | `permission_catalog` + `private.system_role_permissions` (SQL is authoritative). `has_permission` and 5 RLS policies still call `private.subscription_role_permission`, now table-driven. Subscription entitlement gates untouched. TS mirror is guarded by `tests/unit/permissions-drift.node.test.ts`. |
| Existing access preserved | 144 role x permission x org combinations produce identical results before and after (`permissions.test.mjs`). |
| New roles | Built-in templates SUPERVISOR and PURCHASING_OFFICER, plus unlimited custom roles per business. Memberships keep the legacy enum role as a least-privilege floor (CASHIER for custom/template members). `staff.write` and `staff.invite` can never be delegated. |
| Team Access | Member list with emails, role change, deactivate/reactivate (plan staff limit still enforced), custom role editor. Owner-only, audited. |
| Audit foundation | `audit_logs` gains branch, entity type/ref, before/after, details, actor role. Append-only (update/delete/truncate blocked), secrets scrubbed, `audit.read` permission with branch scope. Legacy 4-column inserts still work. |
| Active branch | `src/lib/branch.ts`: cookie preference validated against RLS-visible branches each request. Selector UI ships with the dashboard upgrade so no control exists without effect. |
| Shared UI | `src/components/ui/page.tsx` wraps existing ZYRO classes (section banner, metric card, table wrap, empty state). |
| Navigation | Requested groups (Overview, Sales & Customers, Inventory & Supply, Administration), collapsible, permission-aware. Groups for modules not built yet are added with those modules. |

**Migrations ready, NOT applied:** `20261202100000_permission_architecture`, `20261202100100_audit_foundation`, `20261202100200_team_access`.

**Verification:** `npm run test:sql` (console 97, paid-catalog 38, permissions 144-combination baseline match, team-access 53 checks), `npm run test:foundation` 18/18, `tsc --noEmit` clean, eslint clean. Same 5 stale fixtures fail before and after.

**Apply order note:** the app code calls `my_access`, `team_members` and `list_roles`. Apply the three migrations BEFORE deploying this code.

- **Inventory Control (module 9)** — migration `20261202100400_inventory_control.sql` (not applied): `stock_counts`/`stock_count_lines`, RPCs `inventory_overview`, `start/save/apply/cancel_stock_count`, `stock_count_detail`. Counts apply variance relative to the start snapshot through `adjust_stock` (idempotent, audited). Products never stocked at a branch show as 0 / out of stock. UI: `/workspace/inventory`, `/workspace/inventory/counts/[id]`. Tests: `modules.test.mjs` (42 checks).
- **Suppliers (module 10)** — migration `20261202100500_suppliers.sql` (not applied): profile columns (contact, NTN, terms, notes), `update_supplier` (edit/deactivate, duplicate-name and validation checks, audited), `supplier_directory` (purchasing totals, branch-scoped). UI: `/workspace/suppliers`. `save_supplier` left unchanged. Tests: modules.test.mjs (53 checks).
- **Finance & Expenses (module 11)** — migration `20261202100600_finance_expenses.sql` (not applied): new delegable permission `finance.write` (OWNER, MANAGER, ACCOUNTANT; existing grants unchanged, drift test extended), `expense_categories`, immutable `expenses` ledger (void with reason; idempotent `record_expense`), `expense_list`, `finance_summary` (sales, tax, refunds, expenses; net-before-COGS only with profits.view). UI `/workspace/finance`; nav group "Business Management" introduced. Tests: modules.test.mjs (71 checks).
- **Register sessions & cash (module 2, partial)** — migration `20261202100700_register_sessions.sql` (not applied): `register_sessions`, immutable `cash_movements`, RPCs `open_register`, `record_cash_movement`, `close_register`, `register_overview`. One open register per cashier/branch; expected cash = float + own cash sales − cash refunds ± movements, derived without touching `complete_sale`; variance stored at close. UI `/workspace/registers`. POS does not yet require an open register (deliberate, backward compatible); held carts and split payments remain to do (they need `complete_sale` changes, which are out of scope for the tax-engine protection rule until reviewed). Tests: modules.test.mjs (92 checks).
- **Reports & exports (module 13, partial)** — migration `20261202100800_reports.sql` (not applied): `report_sales` by day/product/payment/cashier (PKT dates, branch-scoped, bounded to a year). UI `/workspace/reports` and CSV export route `/workspace/reports/export` (formula-injection-safe, exact rupee amounts, UTF-8 BOM for Excel). Excel/PDF: no export library is installed and adding one would alter your Windows `node_modules`; CSV opens in Excel and the page prints to PDF. Native .xlsx/.pdf generation is a follow-up if you want a dependency added. Profit/COGS reports not built (sale items do not store unit cost). Tests: modules.test.mjs (103 checks), report-csv node tests.
- **Notifications (module 15)** — migration `20261202100900_alerts.sql` (not applied): `business_alerts` derives live, permission-scoped alerts (out/low stock, registers open >12h, purchase drafts >7d, stock counts open >3d); nothing stored, so nothing stale. UI `/workspace/notifications`. Email/push delivery and read-state are not built (no provider configured). Tests: modules.test.mjs (109 checks).
- **Branch management (module 19)** — migration `20261203100000_branch_management.sql` (not applied): branch address/phone, `create_branch`, `update_branch` (blocks deactivating the last branch or one with an open register/stock count; plan branch limit still enforced by the existing trigger), `set_member_branches` (replaces assignments, owner unrestricted), `branch_overview`. UI `/workspace/branches`. The active-branch selector UI ships with the dashboard upgrade. Tests: modules.test.mjs (127 checks).
- **Staff attendance (module 18)** — migration `20261203100100_attendance.sql` (not applied): immutable `attendance_records`, `clock_in` (idempotent, one open shift per member), `clock_out`, owner-only `close_attendance` with reason, `attendance_report` (own shifts always; branch colleagues for owners/report readers). UI `/workspace/attendance`. Payroll, scheduling/rosters and leave are not built. Tests: modules.test.mjs (141 checks).
- **CRM & loyalty (modules 5/14, partial)** — migration `20261203100200_loyalty_crm.sql` (not applied): `loyalty_settings`, permanent `loyalty_ledger`, idempotent earn-on-completed-sale and refund reversal (accrued when customer data is read; `complete_sale` untouched), owner-only settings, supervisor-level adjustments (never below zero), `customer_directory` with spend/orders/segments (new, repeat, lapsed, prospect). UI `/workspace/customers/loyalty`. NOT built: redeeming points as a till discount (needs a reviewed change to the tax-sensitive checkout), coupons/campaigns, SMS/email/WhatsApp (no provider configured). Tests: modules.test.mjs (160 checks).
- **Transfer state machine (module 8)** — migration `20261203100300_transfer_orders.sql` (not applied): `transfer_orders`/items/receipts, draft → in_transit → partially_received → received, plus cancelled and closed_short. Stock moves only via `adjust_stock` with deterministic request keys (dispatch deducts source, receipts add to destination, in-transit cancel returns stock); receipts are idempotent per request key; cannot receive more than sent; branch access checked on the correct side. The existing instant `transfer_stock` is unchanged. UI `/workspace/transfers/orders`. Tests: modules.test.mjs (183 checks).
- **Purchasing approval & partial receiving (module 7)** — migration `20261203100400_purchasing_approval_partial.sql` (not applied): owner-set approval threshold (default off, so existing behaviour is unchanged), pending/approved/rejected orders, `receive_purchase_partial` (idempotent per request key, via `adjust_stock`), `cancel_purchase_order`, `purchase_orders_overview`. `receive_purchase_order` keeps its signature but now respects approval and only receives the outstanding remainder. UI `/workspace/purchasing/orders`. The original create form on `/workspace/purchasing` is untouched. Tests: modules.test.mjs (204 checks).
- **Dashboard KPIs & branch selector (module 1)** — migration `20261203100500_dashboard_kpis.sql` (not applied): `dashboard_kpis` returns today's sales/orders/average, refunds, expenses, open registers, stock alerts, pending approvals and staff on shift, each only if the caller's permissions allow it. `KpiPanel` is added above the existing analytics (which are untouched) with a branch selector backed by the validated `zyro_branch` cookie. Tests: modules.test.mjs (211 checks).
- **Tax reporting (module 21, partial)** — migration `20261203100600_tax_report.sql` (not applied): `report_tax` groups stored `complete_sale` figures by tax rate (taxable, tax, invoice charge, total); shown as the "Tax summary" report with CSV export. No tax logic was added or changed; FBR/PRA submission remains outside this build. Tests: modules.test.mjs (215 checks).
- **Catalog import (module 6, partial)** — no migration: `/workspace/catalog/import` validates a CSV (≤500 rows, 512 KB) and creates each product through the existing `create_product_with_stock` RPC, so permissions, plan product limits, SKU uniqueness and branch checks are the database's. Per-row results are reported; re-importing is safe. Product variants are NOT built: they require changes through POS, sales items and stock that would touch checkout; deferred deliberately. Tests: csv-parse node tests.
- **Integrations (module 20, status only)** — no migration: `/workspace/integrations` shows FBR/PRA connection status from the existing tax-authority configuration (no secrets) and states plainly which integrations do not exist. Credential entry stays on the existing tax-configuration page. No payment, messaging or accounting connectors were invented.

## 1. What the audit found

### Stack and conventions
- Next.js ^16.4 (webpack build), React 19, Supabase SSR, Zod 4, Vitest, Playwright. `AGENTS.md` says this Next.js has breaking changes: read `node_modules/next/dist/docs/` before writing route/server-action code.
- Styling is plain CSS: tokens in `src/app/globals.css` (`--bg --surface --accent --line --success --warning --danger --sidebar`, light and dark via `.dark` class), plus CSS modules. No Tailwind utility styling in the workspace. New pages must reuse these tokens and the `app-shell / nav-group / nav-item` classes in `src/components/workspace-shell.tsx`.
- Baseline: `npm run typecheck` passes clean. Lint, unit tests and build were not re-run yet. Earlier notes in `docs/PROGRESS.md` record that parallel builds hit Windows EPERM errors and Playwright cannot run in that environment.

### Tenancy and security model (strong, reuse as is)
- Tenant root: `organizations`; `organization_memberships(org, user, role, active)`; `branch_memberships`. Every business table carries `organization_id` with composite FKs `(organization_id, id)`, which blocks cross-tenant references at the schema level.
- Reads go through RLS using `current_org_role`, `can_access_branch` and `has_permission(org, text)`. Authenticated users have SELECT only. All writes are SECURITY DEFINER RPCs that re-check permission and branch access, take advisory locks, and use idempotency keys (`complete_sale`, `process_refund`, `receive_purchase_order`, `transfer_stock`, `adjust_stock`, `save_*`).
- Server side: `requireWorkspace(permission)` resolves the org from the authenticated user's membership. The browser never supplies authority.
- Platform owner is a separate system (`platform_*` RPCs, MFA/AAL2, `private.subscription_admin()`), and billing uses `subscription_plans`, `plan_features(plan, feature, enabled, limit_value)` and limit triggers. Plan gating for new modules must go through `plan_features`.

### Money, tax and inventory
- Money is bigint minor units end to end. Sales snapshot subtotal, discount, taxable, tax, invoice charge and total.
- Tax: `src/lib/money/calculate.ts` (UI estimate) mirrors the authoritative SQL inside `complete_sale`. It supports goods (FBR), service (PRA), exempt, cash vs card as alternatives, and a per-invoice charge. Tax authority config, encrypted credentials, submissions and audit live in `tax_authority_*` tables. This is the engine to extend, never replace.
- Inventory: `inventory(branch, product, quantity CHECK 0..1e9)` plus an `inventory_movements` ledger with request keys. Negative stock is impossible at the DB level.

### Gaps and risks that affect the plan
1. **No git history.** The repo has zero commits and everything is untracked. There is no rollback point. This should be fixed before any code change.
2. **Permission definitions are duplicated** in TS (`src/lib/permissions/index.ts`) and SQL (`has_permission`). The early SQL version I read does not list `tax.write` or `staff.invite`, which the TS grants include. Later migrations may redefine it; I need the live definition before touching roles.
3. **Roles are a fixed Postgres enum** (OWNER, MANAGER, CASHIER, INVENTORY_MANAGER, ACCOUNTANT). Supervisor, Purchasing Officer and custom roles need a permissions table and a role-to-permission mapping, with the enum left in place for compatibility.
4. **Schema limits that block requested features:** `currency = 'PKR'` check; `payment_method` enum is cash/card only; sale status is completed/voided only; purchase status is draft/received/cancelled (no approval or partial receiving); transfers are a single instant row with one product (no states or in-transit); customers hold only name/phone/email; products have no image, brand, variants, tax category column, wholesale price or batch/serial/expiry; `audit_logs` stores only action and entity id, with no before/after values or branch, and is readable by OWNER only.
5. **One organization per user and no branch selector.** `create_business` is unique per creator and `requireWorkspace` takes the earliest membership. The dashboard branch selector therefore needs a server-validated "active branch" concept.
6. **Migration state is uncertain.** 38 local migrations exist, but the last verified live count in `PROGRESS.md` was 18 (19 Nov). `docs/unapplied-migrations/` exists. Live state must be confirmed against staging before any new migration.
7. **Tax defaults differ:** SQL `invoice_charge_minor` default is 100 (PKR 1) while `DEFAULT_TAX.invoiceCharge` in TS is 0n. May be intentional for UI estimates only. I will confirm against the latest tax migrations rather than assume.

## 2. Feature inventory (to confirm by reading each page during its phase)

| Module | Status | Notes |
|---|---|---|
| 1 Dashboard | Partial | Revenue chart and tax summary exist (`workspace_analytics`). Missing most KPIs, filters, branch selector, widgets |
| 2 POS Terminal | Partial | Cash/card checkout, customer pick, cart discount. Missing held carts, variants, split pay, approvals, register sessions |
| 3 Sales | Partial | History, filters, invoice, refunds via `process_refund`. Missing exchanges, reversal workflow, export |
| 4 Orders | Missing | No order table or lifecycle |
| 5 CRM | Minimal | Basic customers only |
| 6 Catalog | Partial | Products, categories, cost split. Missing variants, images, bulk import, price history |
| 7 Purchasing | Partial | Draft and receive only |
| 8 Transfers | Partial | Instant single-product transfer. Needs state machine |
| 9 Inventory control | Partial | Ledger and adjust_stock. Missing counts, reservations, damaged, valuation |
| 10 Suppliers | Partial | `suppliers` table and `save_supplier`, no dedicated page |
| 11 Finance | Missing | No expenses |
| 12 Reports | Missing | Only dashboard analytics |
| 13 Marketing | Missing | |
| 14 Staff and attendance | Partial | Invitations and roles exist. No attendance |
| 15 Branches | Partial | `create_branch`, `set_branch_active`. No management page |
| 16 Team access | Partial | Fixed roles only |
| 17 Audit | Minimal | Thin table, no UI |
| 18 Notifications | Missing | |
| 19 Integrations | Partial | Tax integration status only |
| 20 Settings | Partial | `business_settings` exists |
| 21 Tax config | Done | Extend only |

## 3. Phased plan (each slice: inspect, migration draft, RLS and cross-tenant tests, backend, UI, verify)

**Phase A - Foundation (do first)**
- A0 Initial git commit and backup of the Supabase schema.
- A1 Confirm live migration state on staging.
- A2 Single source of truth for permissions: `role_permissions` / custom roles table, `has_permission` extended additively, TS grants generated from the same list.
- A3 Rich audit table plus `private.log_audit()` helper (append-only, before/after JSON, branch).
- A4 Active-branch resolver and shared UI primitives (stat card, data table, filter bar, empty state) using existing tokens.
- A5 Sidebar regrouping into the requested structure, showing only routes that exist.
- A6 Cross-tenant SQL test harness extended (two orgs, cashier, inactive employee).

**Phase B - Core retail:** B1 register sessions and cash movements, B2 POS upgrades (held carts, split payments, approvals), B3 sales exchanges and reversals, B4 inventory control (counts, reservations, damaged), B5 stock transfer state machine, B6 purchasing approval and partial receiving and supplier invoices, B7 suppliers page, B8 catalog extensions and CSV import, B9 orders.

**Phase C - Management:** finance and expenses, reports and exports, CRM and loyalty, branch management, staff and attendance.

**Phase D - Administration:** audit UI, notifications, integrations page, tax reporting additions, settings subsections, marketing and gift cards.

**Phase E - Advanced:** smart inventory, offline-ready architecture (documentation and sync-safe idempotency only, no offline payments).

Every migration is additive, timestamped, RLS-enabled, and written to `supabase/migrations/` but **not applied** until you approve it against staging first.

## Final verification (2026-12-02)
- `tsc --noEmit` and `eslint src tests`: clean. `npm run test:foundation`: 23 pass, 0 fail. SQL harness `modules`: 215 checks pass.
- `npm run build` could not run in the VM (Windows node_modules, no SWC binary for linux, no network). Run `npm run build` on your machine before deploying.
- Apply all 17 migrations (20261202100000 … 20261203100600, in filename order) to the main project BEFORE deploying this code. All 17 were applied to the main project (POS-SaaS-V2) on 2026-12-02 via `supabase db push`; `migration list --remote` shows 55/55 in sync.

## Dashboard scale pass (2026-12-02)
- The main dashboard (`dashboard.module.css`, `analytics.module.css`, chart) used 36-54px headings, 50px padding and hard-coded dark gradients. Rewritten with the shared tokens at the app's 11-13px scale (page titles 18-22px, compact cards/controls); chart and cards now follow light/dark themes. Global page padding 28/32 -> 20/24, page h1 and metric cards reduced. No CSS zoom/transform used. Not yet visually verified in a browser (no browser reachable from the build VM).

## Dashboard insights (2026-12-02)
- Migration `20261203100700_dashboard_insights.sql` (NOT yet applied): `dashboard_insights(org, branch, category, from, to)` — read-only, needs `sales.read`, branch-scoped. Returns period sales/orders vs the previous equal period, daily series, branch comparison, category and top-product mix, payment mix, refunds. Estimated gross profit (item revenue minus current `product_costs`) only for callers who may see costs; it is an estimate because sale lines do not snapshot unit cost.
- UI: `src/features/dashboard/insights-panel.tsx` (period/branch/category filters via URL, KPI strip with deltas, sales trend, branch comparison, top products, category and payment mix). Renders nothing if the function is not yet deployed. Today's KPI tiles (`.metric-grid`) now use a dense auto-fill grid instead of two giant columns.
- Harness: 9 new checks (range limit, tenant isolation, permission, category validation, cost visibility).

## POS, inventory and sales-history upgrades (2026-12-02)
- POS terminal (client only; payload and tax calculation untouched): category filter chips, shortcuts (F2 search, Esc clear, F9 charge), hold/resume carts and Clear. Held carts live in the browser's localStorage per device (max 20) and are not shared between devices — a server-side held-cart table was deliberately not added.
- Inventory: `/workspace/inventory/movements` (permanent `inventory_movements` ledger with branch, direction, reason and date filters) and `/workspace/inventory/reorder` (low/out items from `inventory_overview`; suggested quantity = bring stock to 2x alert level, a heuristic, not a forecast). No migration.
- Sales history: filters for invoice number, payment method, status (completed/voided) and branch, preserved across pagination. Refund mechanics were not changed.

## Checkout extensions (migrations 20261203100700 and 20261204100000–20261204100400)

**Status: committed, NOT yet pushed to the live database.** Push order is by filename: `npx supabase db push --dry-run` must list exactly these six files, then `npx supabase db push --remote`. Deploy the code only after the push.

| Feature | Implementation |
|---|---|
| Real profit | `sale_item_costs` (cost-role RLS, immutable) is filled by an AFTER INSERT trigger on `sale_items`, so `complete_sale` is untouched. `report_profit` / `dashboard_profit` use the snapshot; sales made before the migration fall back to the current cost and are labelled "Estimated". Visible only to cost roles (`profits.view` / OWNER / MANAGER / INVENTORY_MANAGER / ACCOUNTANT). Reports → "Profit". |
| Variants | Variants are ordinary sibling products (own SKU, price, stock) sharing `variant_group_id` plus a `variant_label`. Edited on the product page; the label shows on POS tiles. |
| Split payments | `complete_sale_split` wraps `complete_sale` (tax logic stays in one place), then records one payment row per tender (cash + card). Idempotent. Register expected-cash counts only the cash tender. |
| Item discounts | Per-line discount, stored in `sale_item_discounts`; added to the invoice discount and spread by the existing tax allocation. |
| Coupons | `coupons` / `coupon_redemptions` (immutable), `validate_coupon`, `save_coupon`; page "Coupons & Promotions" (settings.write). Applies to the subtotal after item discounts; limits and dates enforced in the database at checkout. |
| Held carts | `held_carts` per user and branch (max 20), available on any device; removed when the held sale completes. Replaces the earlier browser-only version. |
| Exchange | Process the refund as usual, then use "Start exchange sale" on the invoice; the new sale is linked in `sale_exchanges` (one link per refund). The refund and the new sale are separate, settled records. |
| Stock on POS | Tiles show the selected branch's available quantity (minus what is in the cart); out-of-stock items are disabled and quantities are capped. The database still enforces stock. |
| Excel / PDF | Reports export `.xlsx` and `.pdf` (dependency-free writers, `src/features/reports/zip.ts`; PDF is Latin text only) beside CSV. |
| Offline | If the server cannot be reached at checkout, the sale is saved on that device as PENDING and replayed with the same idempotency key ("Sync pending sales"). It is not a sale, has no receipt and deducts no stock until synced; a rejected sale (e.g. stock gone) stays queued for review. Browser-local only. |

**Decisions to confirm (business/tax):** a split sale with any cash portion uses the cash tax rate; the card rate applies only when the whole sale is on card. Item discounts reduce taxable value proportionally like the invoice discount. No tax logic was duplicated or changed.

**Not built:** marketing campaigns over SMS/WhatsApp/email (no provider configured). Dashboard profit tile reuses the existing estimated gross-profit figure.
**Untested:** all UI (cannot run a browser here); `npm run build`. SQL: 263 harness checks pass; helpers and export writers have unit tests; xlsx opened with openpyxl and PDF with pdfinfo.

## Business-owner billing and Safepay checkout (migration 20261205100000, NOT yet pushed)
- `/workspace/billing` (owner-only sidebar item) replaces Billing inside Business Settings; `/workspace/settings/subscription` redirects there.
- After onboarding, Starter/no-plan owners land on `/workspace/welcome` (trial dates, no-charge explanation); paid intents land on Billing.
- Checkout: `startCheckout` (server action) -> `request_subscription_checkout` (invoice price from the database) -> `tenant_checkout_invoice` (outstanding amount) -> Safepay sandbox tracker -> `tenant_start_gateway_payment` (PENDING payment) -> hosted checkout. The browser sends only plan id and interval.
- Activation still happens only in `billing_gateway_ingest` after the server re-fetches the tracker from Safepay (webhook `/api/webhooks/safepay` or the return route). Redirects never activate anything.
- Limits: plan/interval changes on an ACTIVE subscription remain a ZYRO-assisted action (existing database rule); sandbox payments activate real subscriptions, so treat any deployment with sandbox keys as a test environment.
