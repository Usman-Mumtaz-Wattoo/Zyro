# ZYRO Control Center — implementation report (1 December 2026)

The Platform Owner Dashboard (`/platform-admin`) was rebuilt as a complete administration console on top of the
existing platform-owner and subscription foundation. No tenant table was recreated, no migration was edited or
deleted, RLS stays enabled everywhere, and the app still has **no service-role key**: every owner operation is a
`SECURITY DEFINER` RPC that re-checks `private.platform_can()` → `private.subscription_admin()` → verified owner +
AAL2 + live Auth session.

## Main-project deployment (1 December 2026)

1. A fresh full custom archive was verified at `D:\ZYRO-SAFE-BACKUPS\zyro-main-svszulwzqkdcvwhagibt-control-center-20261201-124549.dump` (738,512 bytes; 1,095 archive entries). It has not been restore-tested. The exact-target preflight showed three pending migrations:
   - `20261201120000_platform_console_core.sql`
   - `20261201120100_platform_billing.sql`
   - `20261201120200_platform_insights.sql`
2. `scripts/deploy-control-center-main.ps1` applied all three to the main project with exit code 0. A post-deployment CLI dry run reported the remote database up to date. Independent migration-history inspection confirmed 37 recorded versions, ending in the three files above. Read-only catalog checks found the expected platform functions and billing tables; public and private RLS checks passed for inspected objects. Anonymous PostgREST calls to the overview, settings and plan catalog functions returned `42501`, confirming API visibility and denying anonymous access.
3. Things to confirm in staging that a local database cannot prove:
   - `platform_set_user_status` / `platform_revoke_user_sessions` write `auth.users.banned_until` and delete
     `auth.sessions`. If the `postgres` role lacks those privileges the RPC returns a clear 42501 message and nothing
     changes.
   - `auth.audit_log_entries` readability (user detail and audit log degrade gracefully if unavailable).
4. Server environment (never `NEXT_PUBLIC_`): `SAFEPAY_ENVIRONMENT=sandbox`, `SAFEPAY_SANDBOX_API_KEY`,
   `SAFEPAY_SANDBOX_SECRET_KEY`, `SAFEPAY_SANDBOX_WEBHOOK_SECRET`, `ZYRO_BILLING_INGEST_SECRET` (32+ random chars),
   `SITE_URL`. Then Control Center → Settings → Payments → **Register ingest key** and **Test connection**.
5. In the Safepay sandbox dashboard add the webhook endpoint `SITE_URL/api/billing/safepay/webhook`.
6. Optional: schedule `select public.platform_run_billing_cycle();` (service_role) with pg_cron. Until then use
   **Subscriptions → Run billing cycle**.

## What was built

| Area | Route | Highlights |
|---|---|---|
| Shell | all | Collapsible sidebar (persisted), mobile drawer, breadcrumbs, ⌘/Ctrl-K global search, notification center (unread, mark read/all), single-button light/dark toggle, profile menu, toasts |
| Overview | `/platform-admin` | 8 KPIs with 30-day deltas + sparklines, revenue chart (7d/30d/90d/12m/custom), business growth, mutually-exclusive subscription distribution, recent activity, needs-attention, quick actions |
| Businesses | `/businesses`, `/businesses/[id]` | Search, 7 filters, sort, pagination, CSV; profile tabs General/Subscription/Usage/Users/Payments/Activity/Notes; suspend/reactivate/archive (typed name + reason), edit platform metadata, notes, email owner |
| Users | `/users`, `/users/[id]` | Filters (status, role, MFA, dates), profile tabs, suspend/reactivate (Auth ban), revoke sessions, password-reset email via Supabase Auth |
| Subscriptions | `/subscriptions`, `/subscriptions/[id]` | Status metrics, filters, plan change (immediate prorated / period end / pay-to-activate), pause/resume, cancel now / at period end, reactivate, suspend, extend trial, coupons, billing cycle |
| Trials | `/trial-configuration` | Enable, duration, plan, grace, max extension, expiry behaviour, notification schedule + template preview, trial analytics, extensions with reasons |
| Plans & Pricing | `/plans-and-pricing` | FREE as a true zero-price/FREE-interval plan, custom (Enterprise) pricing, identifier, visibility, 14 entitlements, duplicate/archive/restore, comparison, price history, coupons |
| Payments | `/payments`, `/payments/[id]` | Sandbox/offline transactions, TEST DATA labels, status check against Safepay, refunds (offline), gateway health, legacy unverified reports tab preserved |
| Invoices | `/invoices`, `/new`, `/[id]`, `/[id]/print` | Draft → issue (concurrency-safe numbering), credit notes, void, verified offline payment, sandbox test payment, print/PDF, email via mail app |
| Revenue | `/revenue-analytics` | MRR/ARR, collected/net/invoiced/outstanding, new/expansion/contraction/churn MRR, ARPU, LTV (when meaningful), MRR movement, by plan/interval, retention, cancellation reasons, CSV |
| Settings | `/settings` | General, branding, security, administrators & permission matrix, email, notifications, billing, payments, tax, legal, live system health, danger zone |
| Audit | `/audit-logs` | Append-only events with actor, IP, user agent, severity, reason, previous/new values; filters; CSV |

## Financial and security rules enforced in the database

- Money is integer minor units; MRR uses numeric. Currencies are never summed together.
- Subscriptions keep a price snapshot; plan price edits never rewrite existing subscriptions (history table).
- Paid periods start only from a fully paid, non-test invoice. Free/trial → paid creates an invoice; access changes on payment.
- Issued invoices are immutable (trigger); adjustments use numbered credit notes. Voiding is blocked once paid.
- Safepay: sandbox only (`check (environment <> 'LIVE')`), TEST invoices only, webhook HMAC-SHA512 verified,
  idempotent by event key, and the final state always comes from Safepay's reporter API — never the redirect.
- Sandbox payments never change subscriptions and are excluded from revenue.
- Suspended/archived businesses and maintenance mode block every write permission in `public.has_permission`
  while history stays readable. Registrations can be paused by a trigger.
- Platform owner MFA/AAL2 cannot be disabled; settings refuse secret-like keys.

## Verification performed

- On 1 December, after the blue theme, delegated-role session fix and quota-lock check: `npm.cmd test` 195/195; `npm.cmd run typecheck` and `npm.cmd run lint` passed.
- On this Windows workspace, Next's generated route folders initially failed with `EPERM`. Preparing generated route and prerender segment folders inside the production-only webpack configuration fixed the failure: the standard `npm.cmd run build` exited 0 and generated all application routes. A fresh custom output directory also built successfully. This workaround has not been tested on another Windows machine.
- The two unauthenticated Playwright browser checks passed using installed Chrome; Playwright's managed browser is unavailable here. Running with an independently started local test server (`ZYRO_E2E_EXTERNAL_SERVER=1`) avoids the Windows runner's stalled server shutdown. This is not an authenticated owner browser test.
- Signed-out HTTP smoke checks against the local dev server: `/platform-admin` redirects (307), while `/api/platform-admin/session`, `/api/platform-admin/notifications`, and `/api/platform-admin/search` deny access (401).
- The monthly invoice quota now locks its organization before counting sales; a local source-level regression guard checks the lock order. Concurrent live PostgreSQL transactions are still unverified.
- `npm.cmd run test:sql` (PGlite with all 37 migrations): 97 behavioural assertions pass - authorization
  (anon, tenant, AAL1, stale session denied), lifecycle, proration, numbering, immutability, coupons, tax,
  webhook idempotency/signature handling, suspension, maintenance, registrations gate, append-only audit, analytics.
- `npm run test:sql-fixtures`: 11/14 existing rollback fixtures pass; `refund_rounding`, `tax_configuration` and
  `workspace_analytics` fail **identically on the original 34 migrations** (pre-existing stale fixtures).
- Visual check: every major page rendered in light/dark at 1440px and 390px with data produced by the real SQL.

## Not verified / external dependencies

- The main project `svszulwzqkdcvwhagibt` now has all 37 recorded migrations. The missing-migration warning should no longer appear for an authorized owner; a live authenticated owner browser session has not yet been exercised in this verification. Plan, subscription and billing-invoice counts remain zero; the existing two organizations and six sales are still present by count.
- Safepay sandbox calls were not exercised (no credentials here). Endpoints follow Safepay's official SDK
  (`@sfpy/node-core` 0.3.7) and docs; the reporter response amount field is parsed defensively and an unreadable
  amount holds the payment for review instead of settling it.
- Gateway refunds: Safepay's sandbox refund API is not documented in the SDK, so only offline refunds are recordable.
- Email delivery (trial reminders, invoice emails) needs a transactional email provider; the UI opens your mail app.
- Delegated administrators: roles and server-side checks exist, but console sign-in is still owner-only.
- Storage and some reporting entitlements are recorded but not enforced (no tenant feature to meter yet).
