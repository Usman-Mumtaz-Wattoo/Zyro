# Phase 3 - Business Owner Billing Portal

## Current schema status (2026-12-01)

The main project now has 33 recorded migrations, including the permanent Free plan and platform owner directory/report migrations. Subscription plans, organization subscriptions and platform payment reports remain empty; the billing portal must show honest empty states until the authorized owner creates and publishes real plans and enrolls businesses. The historical deployment notes below describe the earlier 29-migration state. Authenticated browser and PostgREST checks remain outstanding.

## Main database availability (2026-11-25)

After explicit approval, the CLI applied `20261124070000_platform_owner.sql` and `20261124120000_subscription_foundation.sql` to project `svszulwzqkdcvwhagibt` through the Session Pooler with CA-backed `verify-full` TLS. The CLI exited 0 and its subsequent dry run found no pending migrations. Independent read-only checks found 29 recorded versions, all five subscription tables and the private platform-owner table, with RLS enabled and the expected read policies and grants. Existing organization, membership, product, sale and purchase-order counts matched the pre-deployment checks. No restore was tested. This confirms schema deployment, not live authorization or concurrency correctness.

There are currently zero plan, subscription and event records. Trial configuration is disabled, and the existing organization remains unenrolled with its current POS access preserved. Plan cards require the authorized platform owner to create and publish real plan names, prices, features and limits. No commercial values have been invented or seeded. A signed-out local billing request redirects to login; this environment's direct PostgREST request timed out, so an authenticated browser check and API schema-cache check remain open.

Post-deployment checks: `npm.cmd test` passed 114/114, `npm.cmd run test:foundation` passed 12/12, TypeScript and ESLint passed. A separate production build directory compiled until Next attempted to create `server/app/invite`, then failed with Windows `EPERM`; manually creating and removing exactly that directory succeeded, so the failing build step still needs diagnosis. The configured platform-owner email is absent locally and no verified platform-owner record exists. Existing organizations and POS records were not changed by plan enrollment.

## Status (2026-11-25)

Development implementation complete; verification remains blocked. Phase 1 live authentication verification and Phase 2 concurrency, RLS and lifecycle verification remain outstanding. The two schema migrations were deployed after this section was originally written; see the current main-database availability note above. This is not production-ready. No Phase 4 work was introduced.

## Implementation

The existing `/workspace/settings/subscription` route now provides:

- Current assigned plan, stored status, monthly/yearly interval, trial dates, billing-period dates, recorded renewal and cancellation dates. Missing dates are not invented. Dates are explicitly shown in Pakistan time.
- Guidance for all six statuses. Elapsed trial/active deadlines are explained even before the expiration job updates stored status. Cancellation is immediate.
- Active published plans with descriptions, monthly/yearly prices, currency, included features and configured limits. Unset prices remain unpublished. PKR prices use 100 paisa per rupee, independently of locale display rounding.
- Exact active branch, membership and product counts matching Phase 2 quota semantics. Staff includes the owner. Unlimited, zero, exceeded, disabled and unavailable limits are distinct. Existing assigned plans remain identifiable even if unavailable for new assignments.
- Subscription event history with actual timestamps and previous/current statuses. Plans and history each paginate in batches of 12 with bounded page parameters and stable ordering.
- Responsive, theme-aware styling, loading, empty and failure states. Failed reads never become fake zero usage or fake subscriptions.

Business settings links to Billing & subscription. The original route is preserved.

## Authorization and data access

`billing-read.ts` is server-only. It calls `requireWorkspace()` to authenticate and select the existing active membership, then requires OWNER before issuing billing queries. Managers, cashiers and other non-owner roles receive not-found through direct route access. Every subscription, event and usage query filters the session-derived organization. Browser parameters only select pagination, never an organization. Returned subscription/event organization IDs are additionally checked before rendering.

The existing user-scoped Supabase client and unchanged RLS provide database enforcement. Plan comparison filters active plans; current assigned plan details use the existing assigned-plan read policy. No service-role credentials, new RPCs, API routes, server mutations or migration were added. Existing platform-owner actions remain separately protected by platform identity/MFA checks.

Cancellation is not offered as a tenant control: the current cancellation RPC requires platform-owner authorization. The portal explains immediate cancellation and directs the owner to ZYRO. No request workflow, payment success, paid activation, entitlement change or email delivery is simulated.

## Files

Created:
- `src/features/subscriptions/billing-model.ts`
- `src/features/subscriptions/billing-read.ts`
- `src/features/subscriptions/billing.module.css`
- `src/app/workspace/settings/subscription/loading.tsx`
- `src/app/workspace/settings/subscription/error.tsx`
- `tests/unit/billing.test.ts`
- `docs/PHASE_3_BILLING_PORTAL.md`

Modified:
- `src/app/workspace/settings/subscription/page.tsx`
- `src/app/workspace/settings/page.tsx`
- `docs/PHASE_2_SUBSCRIPTIONS.md`

The repository was already entirely untracked on master, so these are this development pass's files, not a claim about the full Git diff.

## Automated evidence

- `npm.cmd test`: PASS, 112 tests in 9 files. Initial run found a real PKR minor-unit formatting bug (111 passed, 1 failed); corrected and rerun successfully.
- `npm.cmd run test:foundation`: PASS, 12 tests.
- `npm.cmd run typecheck`: PASS on rerun. An overlapping Playwright startup temporarily removed generated `.next-e2e/dev/types` files and caused TS6053 in an intermediate run; subsequent standalone typecheck passed.
- `npm.cmd run lint`: PASS.
- `npm.cmd run build`: FAIL, exit 1. Webpack reported `EPERM: operation not permitted, mkdir 'D:\Usman\POS SaaS V2\.next-production\server\app\invite'`. Existing build settings/checks were not disabled. Public Supabase environment values were blanked for the build.
- Browser execution: final result recorded below. The Playwright configuration blanks Supabase connection settings. No authenticated live browser tests are claimed.
- SQL/concurrency/RLS execution: NOT EXECUTED. No authorized disposable database was used; production and staging untouched.

The 17 new unit cases cover owner loading, four denied roles, signed-out access, cross-tenant returned data rejection, organization/active query filters, missing configuration versus empty history, published-plan filtering, preserved timestamps, tenant denial at platform actions, minor-unit prices, capacities, deadlines and bounded pagination. They use mocked database/session boundaries: they do not prove deployed RLS or genuine session behavior.

## Manual browser checks and staging prerequisites

1. Start the local application using `npm.cmd run dev` against an environment you have independently authorized. Sign in as an existing business owner and open Business settings > Billing & subscription.
2. Check plan/status/interval and each recorded date against that organization's records. Empty subscriptions must show an unenrolled state; absent migration/query failure must show unavailable, with no invented data.
3. Compare displayed active branch, membership (including owner) and product counts with the database. Check unlimited, disabled, at-limit and over-limit configurations in authorized staging only. Check all configured capabilities and prices, including unset prices and PKR minor units.
4. Check monthly/yearly plan prices, inactive-plan omission from available choices and continued identification of an already assigned inactive plan. No plan-selection control may grant access or trigger payment.
5. Check history empty state, timestamps and pagination with real authorized records. Try adding an organization query parameter: it must not switch data. Compare two owner accounts from separate organizations.
6. Open the route directly as cashier and manager: deny access. Signed-out sessions must follow existing login routing. Test expired sessions and the existing platform-owner MFA boundary on staging.
7. Check all subscription statuses, especially immediate cancellation and an elapsed trial/active period before the expiry scheduler runs. Historical POS records must remain readable with existing permissions; restricted mutations must still fail under Phase 2 enforcement.
8. Check narrow/mobile and desktop widths in light/dark themes, loading/error states, keyboard focus and pagination. Tenant cancellation/activation/price editing controls must be absent.
9. Complete outstanding Phase 1 staging checks and Phase 2 migration/RLS/onboarding/expiry/concurrency suites through a separately approved process. No migration is authorized by this document.

## Deferred and limitations

Payment gateways, recurring billing, payment verification, financial receipts/history, paid activation, online upgrades, plan-change requests, self-service cancellation and period-end cancellation remain unimplemented. No fake data is used. Existing workspace membership selection is retained; this phase does not add an organization switcher. Exact count performance and visual rendering still need realistic staging/browser verification. A successful production build and executed browser suite are required before approval/deployment.

### Browser command result

npm.cmd run test:e2e was started but stalled waiting for its webServer at 127.0.0.1:3100. A local Test-NetConnection probe returned False. The stalled command was interrupted; no browser assertions executed and no browser pass is claimed. Next's generated next-env.d.ts imports were restored to the production output path after the dev-server attempt. No firewall or security setting was changed.

