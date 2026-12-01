# Subscription foundation

## Main project deployment update (2026-12-01)

The approved permanent Free plan migration was deployed to `svszulwzqkdcvwhagibt` as `20261130233632_permanent_free_subscriptions.sql`, followed by the platform business directory (`20261130233700`), user directory (`20261130233723`) and payment reports (`20261130233749`). The Supabase migration API recorded each applied version; local filenames were aligned to those remote versions to prevent duplicate CLI execution. Read-only checks found 33 migration records, the new Free-plan column and trial constraint, all three owner-only directory/report RPCs, and RLS enabled on the private report table. Before and after deployment there were 2 organizations, 6 sales and 3 products. No plans, subscriptions or payment reports were inserted. Live SQL calls without an authenticated owner session returned SQLSTATE 42501 from each of the three owner-only directory/report functions. The verified backup predates this deployment; it was not restored or tested. Local `npm.cmd test` passed 172/172, `npm.cmd run test:foundation` passed 12/12, TypeScript and ESLint passed. `npm.cmd run build` failed with Windows EPERM creating `.next-production/static/chunks/app/platform-admin/[[...section]]`. `npm.cmd run test:e2e` reached Playwright but its two browser tests failed because the Chromium executable is not installed in this sandbox; the hanging reporter was interrupted with exit 1. Live owner-browser checks, SQL authorization and concurrency fixtures, and the Windows production build remain outstanding. Commercial plans and prices have not been configured.

A second, sequential build using a fresh `.next-zyro-final-check` directory failed with the same Windows EPERM at `static/chunks/app/platform-admin/[[...section]]`. A read-only migration-history comparison found an exact 33/33 match between local SQL filenames and the remote versions. Authenticated and anonymous roles have no direct SELECT grant on `private.platform_payment_reports`; RLS is enabled and it has no permissive policies. The live owner session and PostgREST responses still require an authenticated browser check.

## Deployment update (2026-11-25)

With explicit authorization, the reviewed platform-owner and subscription-foundation migrations were applied to main project `svszulwzqkdcvwhagibt` in that order. CLI deployment exited 0; a post-deployment dry run reported no pending migrations. Read-only catalog checks confirmed 29 recorded versions, five subscription tables, RLS, read policies and grants. Pre-existing organization, membership, product, sales and purchasing counts matched the earlier snapshot. The plan and subscription tables are empty; trial configuration is disabled. No restore was tested. Live MFA/tenant RLS, quota contention, lifecycle jobs, PostgREST and authenticated browser checks are not yet verified. The earlier review below describes the state before deployment and is retained as historical evidence. Phase 2 is not production-approved.

## Latest verification decision — KEEP PHASE 2 BLOCKED

The final blocker-resolution pass on 2026-11-24 re-read the migration, database tests, action guards, onboarding and mutation callers. All five earlier fixes remain in their execution paths. This is a static review, not a successful SQL execution result. The organization primary key prevents duplicate subscriptions; subscription_plan_lookup indexes the plan foreign key. Historical SELECT policies use the original role/branch checks while mutation RPCs retain subscription checks. The quota trigger versions the subscription row before counting. The expected read-committed and repeatable-read behavior still requires database execution.

This pass expanded database tests for expiry-job idempotency, single expiration events, invalid PAST_DUE periods, and branch/staff/product contention under both READ COMMITTED and REPEATABLE READ. None were executed. No PostgreSQL/psql/Docker executable was found on PATH and no permitted disposable database was configured. No database was connected to, activated, seeded or changed. No migrations were applied.

Latest local command results are 95 unit tests passed, 12 foundation checks passed, ESLint passed and TypeScript passed. Production build FAILED. Browser tests did not reach execution and were stopped. The initial diagnostic launcher also failed because its temporary preload path did not exist; it was corrected before collecting the build results below.

### Build evidence

The normal `npm.cmd run build` failed with exit 1 at `.next-production/server/app/forgot-password`. A clean separate `.next-final-verification` build compiled and completed Next's TypeScript stage, then failed prerendering `/_not-found` at `.next-final-verification/server/app/_not-found.segments/_not-found`. Thus isolated output did not resolve the failure. The runtime error was `EPERM`, syscall `mkdir`. A temporary logging preload preserved errors and captured this call path from the normal webpack build:

```text
fs.mkdir
next/dist/compiled/webpack/bundle5.js:29:1428811 (mkdirp)
next/dist/compiled/webpack/bundle5.js:29:145336
next/dist/compiled/neo-async/async.js:1:14262 (arrayIterator)
next/dist/compiled/neo-async/async.js:1:5027 (timesSync)
next/dist/compiled/neo-async/async.js:1:14208 (eachLimit)
next/dist/compiled/webpack/bundle5.js:29:142228 (emitFiles)
node:fs:188:23 (FSReqCallback.oncomplete)
```

The repository ACL reported owner IBRAXIS\sophi with an Administrators FullControl entry. No pre-existing Node process or listener was visible to the available process/network queries. Earlier direct directory write probes passed, including parallel creation. These observations do not establish that every OS handle or security filter is absent. Defender status failed because the ConfigDefender module requires unsupported PowerShell remoting; Windows event-log access was denied. Antivirus interference cannot be confirmed or ruled out. No security controls were disabled. Next configuration was unchanged, temporary generated TypeScript includes were removed and the diagnostic preload was removed. The underlying filesystem restriction remains unresolved.

### Browser evidence

Playwright uses port 3100 consistently for baseURL, readiness URL and the `next dev --hostname 127.0.0.1 --port 3100` command. Its server launch emitted Node warnings but never became reachable by the runner. A minimal Node TCP server successfully listened on 3100, and then on unused alternate port 43117. Connecting to each server from the same process failed with `connect EACCES 127.0.0.1:3100` and `connect EACCES 127.0.0.1:43117`. This reproduces the connection blocker without Next or Playwright and shows that changing the port does not resolve it. Firewall/security attribution remains unconfirmed due to restricted diagnostic access. No firewall changes were made.

### Required evidence before approval

1. A successful normal production build in an environment with working filesystem access.
2. An executed Playwright suite with working localhost sockets.
3. Phase 1 genuine AAL1/AAL2, revocation/logout and tenant-role tests.
4. On an explicitly authorized isolated database, verify migration dependencies and named policies, then execute subscriptions.sql and all six isolationtester permutations. Confirm staff/product/branch limits on creation and reactivation, including concurrent attempts and serialization retries.
5. Test historical SELECT policies with actual owner, manager, inventory manager and cashier sessions across two tenants and assigned branches after EXPIRED, CANCELLED and SUSPENDED. Verify sales/receipts/refunds/customer records remain intact and restricted mutations fail.
6. Test real onboarding retries, missing configuration, duplicate trial prevention, immediate cancellation, unauthorized direct RPC/DML, and expiry before the scheduled job runs. Verify job idempotency and install/monitor the expiration schedule only when authorized.

No claim of SQL, concurrency, browser or production readiness is made. Phase 3 was subsequently authorized for development only; see PHASE_3_BILLING_PORTAL.md. Phase 2 approval remains blocked.

Phase 1 still awaits live verification. At the time of this earlier local review, Phase 2 migration `20261124120000_subscription_foundation.sql` was unapplied; see the deployment update above. No commercial prices or plans are seeded.

## Architecture and rollout

The repository uses Supabase SQL migrations and authenticated RPCs for tenant mutations. There is no Prisma schema in the inspected application source. Organizations, memberships, branches and existing role permissions are reused. The subscription has a unique organization primary key, one lifetime trial, and an append-only event history available to its owner. Global plans and normalized plan features are managed through MFA-authorized RPCs using the Phase 1 identity record. Tenant roles cannot manage global configuration.

Trial configuration starts disabled with a proposed 14-day duration. A platform owner must create an active plan and enable trial enrollment before commercial onboarding. Existing and un-enrolled businesses retain access as an explicit compatibility policy. Turning rollout off also leaves future businesses un-enrolled. Do not enable commercial onboarding until this configuration has been verified. No automatic migration of existing accounts occurs.

The initial OWNER membership triggers trial creation inside the existing onboarding transaction. Conflict handling preserves original dates and prevents duplicate events. Branch creation follows in the same transaction. Configure at least one branch and staff capacity in the trial plan. A disabled plan stops new trial assignment but preserves existing subscription features. Feature edits apply immediately to existing assignments. Lowered limits block additions, preserving existing resources.

## Entitlements

| Operation | Policy |
|---|---|
| Sales history, receipts, refunds, customer records, tax and business settings, basic analytics | Existing role and branch permissions remain available |
| New sales | Active trial or ACTIVE subscription, pos feature |
| Catalog mutations | catalog feature, products feature and active product limit for additions/reactivation |
| Inventory adjustments/transfers | inventory feature through existing database permission checks |
| Purchasing order creation/receipt | inventory permissions plus purchasing feature |
| Branch creation/reactivation | branches feature and active branch limit |
| Staff joining/reactivation | staff feature and active membership limit, owner counts toward usage |
| Staff invitations | Existing role checks; capacity enforced when accepted |

Counts are serialized using the organization row. Database checks protect existing server actions and direct RPC callers. Existing RLS membership/branch checks remain in place. Read access is preserved. There is no separate advanced reporting product yet, so current analytics remains available. Feature names are centralized for the UI and constrained in SQL.

The final review added a subscription-row version update at the quota boundary. Repeatable-read transactions with an outdated snapshot must retry after serialization failure instead of counting outdated rows. The original role map is now a separate private helper used by inventory, purchasing, supplier and transfer SELECT policies. Their pre-subscription membership and branch restrictions are preserved while writes remain subscription-gated. Missing trial configuration raises an explicit error. ACTIVE and PAST_DUE require a valid billing period. A plan foreign-key lookup index was added.

## Lifecycle

TRIALING becomes EXPIRED when its deadline passes. ACTIVE and PAST_DUE expire at period_end. Entitlements evaluate deadlines on every operation, independent of stored status or scheduler timing. PAST_DUE, CANCELLED, EXPIRED and SUSPENDED deny restricted operations. Cancellation is immediate, recorded with cancelled_at. Platform administrators may cancel or suspend TRIALING/ACTIVE/PAST_DUE, or expire a due TRIALING/ACTIVE/PAST_DUE subscription. Repeating a status is idempotent. Other transitions are rejected.

The schema supports monthly/yearly periods and renewal dates. ACTIVE requires a valid period. Activation, renewal and restoring suspended subscriptions are reserved for future verified settlement services. No exposed Phase 2 RPC can activate paid service. Plan changes and period updates produce events at the database boundary when a future trusted service implements them. No reminders or payments are sent.

## Scheduler requirement

After staging approval, schedule `select public.expire_subscriptions();` every minute using a trusted database scheduler. A project operator can configure pg_cron if supported by staging. Do not expose scheduler credentials in the browser. The function grants execution to service_role only, with no new service-role capability in the web application. Until the job is installed, enforcement is timely but persisted statuses/events await the next run. Monitor failures and alert the operator.

## Staging validation

First complete Phase 1 checks. Inspect the target migration history and review the new SQL. Apply only through the approved staging migration process. This work does not authorize production deployment. Run `supabase/tests/subscriptions.sql` on staging as the operator, which rolls its fixtures back. Test two concurrent branch/product/staff additions at a one-slot boundary. Test genuine owner MFA, tenant roles, direct plan mutation denial, trial onboarding retries, expiry without browsing, cancelled/suspended restrictions, refunds and invoice reprints after expiry. Check rollback of failed onboarding and preservation of historical sales. Verify trial-disabled compatibility intentionally before rollout.

Run `npm.cmd test`, `npm.cmd run test:foundation`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run build`, and `npm.cmd run test:e2e`. Unit tests validate configuration and server authorization. SQL lifecycle/limit/isolation tests require staging and are not claimed as executed locally.

The platform portal shows up to 100 plans/subscriptions with explicit limits. Migration absence or query failure yields an unavailable state. Business owners can access the subscription overview from Business settings. Plan and status forms use server actions and surface failed operations through Next's error handling. Online payments, plan upgrades, billing history and revenue reporting remain future work.

## Local verification on 2026-11-24

Vitest passed 94 tests, foundation passed 12 checks, and ESLint and TypeScript passed. The new SQL tests were prepared but not executed. No local PostgreSQL, psql or Docker executable was available on PATH. Three webpack builds failed with Windows EPERM while creating generated route directories. An alternate Turbopack build stalled and was stopped without a completion result. Playwright started but stalled waiting for its local server and was stopped without test results. These are outstanding verification blockers. No migrations were applied and no database connections were made. Both Phase 1 live verification and Phase 2 staging verification remain outstanding.

Final-review rerun passed 95 unit tests, 12 foundation checks, ESLint and TypeScript. Omitted price fields now remain unset instead of becoming zero. New SQL regression assertions cover retained read/refund permissions, denied writes, cross-tenant role denial and missing trial configuration. `supabase/tests/subscription_limits.spec` provides an unexecuted PostgreSQL isolationtester regression for overlapping branch creation under repeatable read. The same trigger protects staff and product quotas; their concurrent cases still require staging tests.

Build diagnostics found no visible pre-existing Node processes, no temporary TypeScript includes, and writable isolated build output. Forty parallel directory-creation probes passed. Both a fresh normal webpack build and a temporary webpack-worker-disabled build failed with EPERM on generated route directories. The worker setting was restored. The filesystem error's underlying cause remains unresolved. Migration depends on Phase 1, existing private membership helpers, purchasing/inventory tables and their named SELECT policies. Object-name collisions abort the transaction; no existing objects should be dropped to force installation. Cancellation is immediate. Period-end cancellation is not implemented. The final approval remains blocked on database, build and browser verification.

The browser-test server wait was diagnosed further by a local HTTP probe to 127.0.0.1:3100. Windows rejected the socket connection with an access-permissions error. Playwright was stopped without test results. This environment restriction remains a browser-verification blocker.

## Phase 3 development follow-up - 2026-11-25

The owner subscription route now includes real-data plan comparison, active resource usage and paginated event history. It remains read-only and owner-authorized; no migration, RLS change, payment integration or entitlement relaxation was introduced. The latest unit run passed 112 tests; foundation passed 12, ESLint and standalone TypeScript passed. The production build failed with EPERM creating .next-production/server/app/invite. See PHASE_3_BILLING_PORTAL.md for full command evidence and browser status. Phase 1 live verification and Phase 2 SQL/concurrency/browser/build requirements remain outstanding.
