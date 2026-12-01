# Development checkpoint - 19 November 2026 (Pakistan)

## Dashboard tax reporting follow-up

Added a database-side daily sales summary for FBR goods tax, PRA services tax,
and the legacy PRA invoice charge. It aggregates finalized sales snapshots via a
SECURITY INVOKER function, so existing sales RLS policies retain tenant and
branch scoping. The workspace dashboard now shows all three totals alongside
today's completed sales. The rollback-only tax SQL suite now asserts expected
totals across disabled, PRA-only, FBR-only, and both-enabled invoices. Migration
`20261119102810_tax_dashboard_summary` is applied. TypeScript, lint, 42 Vitest
tests, and 12 foundation tests pass. The SQL integration suite remains for a
disposable database and was not run against the business workspace.

## Full category lookup from product forms

Product create/edit forms now search category names across the full organization,
so products can be assigned categories beyond the first 500. Editing a product
retains its existing category even when it is outside the initial category page.
The search action requires `catalog.write`, validates and escapes the query, and
scopes results to the active organization. TypeScript, lint, 28 Vitest tests, and
12 foundation tests pass. Authenticated browser verification remains outstanding.

## Full customer lookup at checkout

The POS customer picker now searches the full business customer list by name or
phone, beyond the 500 initially loaded. Its server action requires `pos.sell`,
validates the query, and scopes results to the current organization; the customer
table's existing `sales.read` RLS policy continues to control row access. The
cashier can retain the selected result when searching again. TypeScript, lint, 18
Vitest tests, and 12 foundation tests pass. Browser verification is still blocked
by the local browser environment.

## Full product lookup in inventory operations

Purchasing and stock transfers now support explicit on-demand search across the
full active catalog, including items beyond the 500 initially loaded. Search runs
through a server action guarded by `inventory.write`, organization-scoped, and
matches product name, exact SKU, or exact barcode. Purchasing results include the
authorized product cost so a selected product receives its last recorded cost by
default. Purchase-order supplier selection now also searches active suppliers by
name, phone, or email beyond the first 500. Existing transaction RPCs remain
authoritative for saving drafts and transfers. TypeScript, lint, 18 Vitest tests,
and 12 foundation tests pass. An authenticated walkthrough remains blocked by the
current browser environment.

## List and date-filter correctness

Standardized list pages around Supabase's inclusive range semantics. Catalog and
category lists already hid the sentinel row; customer and sales lists displayed
it, causing 26 rows and a repeated record on the next page. All four lists now
share one page-window helper and consistently show 25 rows. Added unit coverage for
page offsets, the 25/26-row boundary, and next-page detection. Sales history date
filters now reject impossible calendar dates, report reversed ranges, and calculate
exclusive end-of-day timestamps from Pakistan time without relying on the host
timezone.

After these changes, TypeScript, lint, and 18 Vitest tests pass; the 12 foundation
tests pass as well. A fresh production build remains blocked by Windows `EPERM`
errors while Next creates generated output directories. One attempt failed during
webpack output creation; another reached static prerendering before failing. The
only full production build success predates these source edits, so a current full
build remains unverified.

## Extended verification pass

Earlier in this pass, `npm.cmd run typecheck`, `npm.cmd run lint`,
`npm.cmd test` (12 passed), and `npm.cmd run test:foundation` (12 passed) passed.
A full production build completed with all 21 routes before the pagination edit
when Next.js used one worker. The default parallel build repeatedly hit `EPERM`
while creating generated route directories in this Windows workspace;
`experimental.cpus: 1` is set in `next.config.ts`, but does not fully resolve the
intermittent filesystem failure.

The Playwright suite remains blocked in this environment. Its isolated dev server
did not become reachable on loopback, and a direct local socket probe returned
Windows `WSAEACCES` (socket access forbidden). Installing Playwright Chromium also
failed because DNS/network access to `cdn.playwright.dev` is unavailable. The app's
E2E assertions therefore have not run. The rollback-only SQL suites were not run
against the connected business database; they require a disposable database. No
business records were changed during this pass.

Read-only Supabase verification: project `POS-SaaS-V2` is `ACTIVE_HEALTHY`; the
health advisor has no findings; and all 18 live migration versions match the local
active migration sequence. The security advisor reports 21 permission-checked
`SECURITY DEFINER` RPCs and disabled leaked-password protection. The performance
advisor reports 22 foreign keys without covering indexes and 7 unused indexes.
These were reviewed but not changed: index decisions need real workload evidence,
and auth protection is a dashboard setting. Invitation acceptance, checkout,
refund, purchasing, and transfer transactions still need verification with
disposable records in a test project.

## Verification follow-up

The setup browser suite now starts an isolated, unconfigured webpack app on port 3100 with separate output in .next-e2e. Updated the sign-in selector and added actual horizontal-overflow and theme-persistence assertions. TypeScript and targeted lint pass. All 12 Vitest and 12 foundation checks pass, and full lint passes. The browser run reached both tests but could not launch because the Playwright Chromium executable is missing. Production build retry failed with EPERM creating .next-production/server/app/register. Live transaction and separate-account invitation verification remain outstanding.
## Latest product progress

Authenticated owner walkthrough caught a runtime permission error on `/workspace/staff`. The invitation read policy called the revoked public `current_org_role` alias. Migration `20261118000123_staff_invitation_private_read_policy` switches the policy to the authenticated private helper. The connected project now has 18 migrations. Read-only SQL confirms the policy expression, and a fresh browser load shows the team invitation form and pending list. Category management and POS also load; this owner's catalog remains empty. No invitations, products, sales, or staff memberships were changed during the walkthrough.

Returns screen update: invoice details now read refund item quantities for that sale, compute remaining units per sold line, and show sold/remaining/return-now columns. Fully returned items cannot be entered again, and the form is replaced with an all-items-returned message when none remain. The database refund RPC still performs the authoritative check under lock, so a concurrent return cannot over-refund. Typecheck, lint, and 12 Vitest tests pass. No refund or stock data was changed for this UI review; a live partial-return walkthrough remains outstanding.

POS catalog lookup now searches the full active tenant catalog on demand for SKU, barcode, or name matches. The first 500 products still render immediately; a cashier can explicitly search beyond them, and an exact scanner Enter match is added to the cart. Results are scoped by `pos.sell`, organization ID, active status, and existing product RLS. Typecheck, lint, and 12 Vitest tests pass. The production build retry hit the known workspace `EPERM` while creating `.next-production/static/chunks/app`, before compilation; a prior full webpack build succeeded. No authenticated large-catalog walkthrough was possible with the current empty business catalog.

Cashier payment input correction: the POS page now loads the organization's current cash/card tax basis points and invoice charge for the on-screen estimate. Previously the estimate always used defaults despite editable business settings. Invalid discount and cash input now shows an error and blocks submission instead of silently becoming zero; overlarge cart lines render a warning instead of crashing the page. The database continues to recalculate and enforce the final total. No sale or financial data was created in this review. Typecheck, lint, and 12 Vitest tests passed; an authenticated checkout with real catalog data remains outstanding.

Transaction UI review fixed request-key lifecycle in checkout, purchasing, and transfers. “Start next sale” now remounts the cashier form after success, clearing the completed action state and issuing a fresh idempotency key. Purchase drafts and transfers present a new-operation button after success, while purchase receiving retains one key across rerenders and disables repeat submission after success. No business transactions were created during this review. Typecheck, lint, and all 12 Vitest tests pass. A fresh production build compiled and typechecked, but this workspace intermittently returned `EPERM` when Next.js workers created generated directories; an earlier complete build of all 21 routes succeeded. The UI behavior still needs an authenticated test with safe data.

Production build milestone: `npm.cmd run build` now completes successfully, compiling, typechecking, generating 21 routes, and collecting build traces. The standard script uses webpack and outputs to `.next-production`, separate from the running dev server. A direct Turbopack build still exits while starting its CSS worker (`node process exited before we could connect`). Next.js added `.next-production` generated type paths to `tsconfig.json` during the successful build. An unauthenticated browser visit confirmed the invitation route renders and a valid-format link preserves its destination through the sign-in page. Acceptance with a real, separate staff account is not verified.

Advisor review after the invitation migration: health has no findings. Security reports 21 authenticated-callable `SECURITY DEFINER` functions (including the permission-checked invitation RPCs) and leaked-password protection disabled. Performance reports 22 unindexed foreign keys and 8 unused indexes; review against real workload before changing indexes. See the [security definer guidance](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) and [password protection setting](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

Staff invitations now use owner-only database functions to create an email-bound, single-use link with a seven-day expiry, accept it after signup or sign-in, and revoke it while pending. Migration `20261117233402_staff_invitations` is applied; the project has 17 migrations. Only a SHA-256 digest of the token is stored. Read-only checks confirmed RLS, no direct table inserts by authenticated or anonymous users, and no anonymous execute permission on invitation functions. The owner shares the link manually; automated email delivery is not integrated. No invitation or team member was created during development. An authenticated acceptance walkthrough with a separate staff account remains outstanding.

Visual check: the login and signup pages retain the reference blue composition at desktop size; signup also fits a 390px phone viewport. The dark signup theme and invitation error page render legibly. Invitation signup now says the account will join a team, while ordinary signup retains the business-setup message. The original light-theme preference and default viewport were restored after the check.

The POS now has a shared blue visual system for its landing, sign-in, sign-up and workspace pages. Google OAuth uses the existing Supabase callback flow and the owner reported it working after enabling the Google provider. The local OAuth start uses the request's trusted local origin, avoiding a `localhost`/`127.0.0.1` PKCE cookie mismatch. This report is user confirmation; a complete automated Google account walkthrough has not been run.

The catalog gained a category management screen at `/workspace/catalog/categories` using the existing permission-checked `create_category` RPC. Catalog search can now filter by a category or uncategorized products; the selected filter survives paging. Category rename is now available at `/workspace/catalog/categories/[id]`. Migration `20261117232538_rename_category` was applied to the connected Supabase project and added a tenant-scoped, permission-checked rename function and audit entry. The category ID remains unchanged, so product assignments are preserved. No business category data was changed during development. The protected route redirects an unauthenticated browser to login; these screens have not yet been visually checked under an authenticated session.

Remaining work: invitation acceptance walkthrough with a separate account, live checkout/refund/purchasing/transfer checks on safe test data, account password-protection setting, performance review, and deployment readiness checks. The standard webpack production build succeeds; direct Turbopack remains blocked by its worker startup in this environment.

## Earlier checkpoint (historical build attempts)

The stock-transfer workflow is implemented end to end, and two newly verified fixes are deployed. Supabase project `svszulwzqkdcvwhagibt` records 17 applied migrations after the staff invitation migration. Migration `20261117215251_cumulative_refund_rounding` allocates invoice discounts and tax cumulatively across partial refunds, permits zero-value incremental refunds caused by minor-unit rounding, and rejects duplicate item lines in one request. Migration `20261117220711_private_helper_read_policies` updates the purchasing and transfer read policies to use the private access helper, fixing permission errors in both pages. The rollback-only refund regression expects a 102-minor-unit invoice to refund as 1, 0, and 101 across three one-unit returns; it has not been run against the live database.

Signed in with the supplied owner account and completed a read-only browser walkthrough. Workspace, catalog, POS, sales history, customers, business settings, and team access loaded. Purchasing and stock transfers initially failed with `permission denied for function can_access_branch`; after the policy migration, both pages loaded. The account has one active branch and an empty catalog, so checkout and transfers have no data to operate on. No business records were created or changed during the walkthrough.

Latest local verification after this change:

- `npm.cmd run typecheck`: passed.
- `npm.cmd run lint`: passed.
- Supabase migration list: confirms stock transfer migration applied.
- Read-only database inspection confirms cumulative refund logic is deployed, duplicate items are rejected, and `refunds.amount_minor` accepts zero.
- Browser walkthrough confirms purchasing and transfer pages load after migration `20261117220711_private_helper_read_policies`.
- `npm.cmd exec next build -- --webpack`: blocked by `EPERM` creating `.next/types/app/workspace/catalog`.
- Retried with `NEXT_DIST_DIR=.next-production`: blocked by the same `EPERM` creating `.next-production/types/app/auth`, so the output directory is not the cause we can fix from app code.
- Default Turbopack build: worker process exits before CSS compilation; no source compilation result.

Follow-up on 18 November: dependencies are present and `npm.cmd run typecheck` and
`npm.cmd run lint` both pass. Re-running `NEXT_DIST_DIR=.next-production npm.cmd run
build -- --webpack` still fails at `EPERM` while creating
`.next-production/server/app/workspace`. A direct PowerShell directory-create check
for that exact path succeeds, so the failure is specific to the Next.js build process
under this workspace. Retrying after the directory existed produced the same error.
No source or database changes were needed, and the existing development server was
left untouched.

An isolated build copy in the system temporary folder was also attempted. The copy
was created, but offline npm installation could not complete because the local cache
does not contain `zod-validation-error@4.0.2`; external registry access remains
unavailable. A separate `D:\workspace` target was denied by this session's filesystem
permissions. After the temporary-copy attempt, project `typecheck`, `lint`, and all
12 foundation tests still passed.

The broader product remains an MVP in progress. Those earlier build attempts failed; the webpack build now succeeds as recorded above. A signed-in walkthrough of the new screens is still outstanding. Git metadata changes are restricted by the current environment, so there is no new commit.

## Latest code review

### Migration source reconciliation

On 18 November, a read-only comparison found that the local migration directory did not match Supabase's applied history: it lacked `atomic_checkout` and `private_access_helpers`, used different version identifiers, and included an unapplied dashboard script. I retrieved the 12 recorded SQL migrations from `supabase_migrations.schema_migrations` and restored them to `supabase/migrations/` using the exact applied version IDs and SQL. The prior local copies are preserved in `docs/migration-archive-local-before-sync/`; the unapplied dashboard SQL is preserved separately in `docs/unapplied-migrations/` and is not in the active migration directory. The live project's migration history was not modified.

The live project lookup returned `ACTIVE_HEALTHY`; its health advisor returned no findings. Security findings remain: 17 authenticated `SECURITY DEFINER` RPCs (each app transaction endpoint with permission checks) and leaked-password protection disabled. Performance findings remain informational: 21 foreign-key indexes and 10 unused indexes need review against real workload. No user data was added or changed.

Post-reconciliation verification: local migration filenames and order match all 12 Supabase migration records exactly. `npm.cmd run typecheck` and `npm.cmd run lint` passed; Vitest passed 12 tests and the foundation suite passed 12 tests. The migration reconciliation changed only local source/documentation files; it did not apply anything to Supabase.

### Checkout customer authorization order

The checkout wrapper previously looked up `p_customer_id` before checking the caller's `pos.sell` permission and branch access, creating a customer-existence oracle for authenticated users. Migration `20261117214343_checkout_authorization_order` now runs both authorization checks before that lookup. It is applied to Supabase and present in the local migration directory. A rollback-only regression case is in `supabase/tests/checkout_authorization_order.sql`; it was not run against the app database because its header requires a disposable test database. A read-only query verified the deployed function order: permission check at position 110, branch check at 173, customer lookup at 369; the function retains its restricted search path and authenticated grant. The security advisor still reports the existing 17 permission-checked privileged RPCs and disabled leaked-password protection.

The tax-settings form previously multiplied decimal percentages by 100 using JavaScript `Number`, which rejected some valid inputs (for example `0.29`, represented as `28.999999999999996`). It now parses the decimal digits directly into integer basis points. Coverage includes values such as 0.29%, 0.57%, 1.15%, 12.34%, the 100% boundary, and invalid precision/range inputs.

Verification after the fix: `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test` (12 passed), and `npm.cmd run test:foundation` (12 passed).

Checkout search now loads each product's barcode and matches exact scanned barcodes, alongside product names and SKUs. Updated the field hint accordingly. Latest verification after both changes: `npm.cmd run typecheck` exit 0, `npm.cmd run lint` exit 0, Vitest 12 passed, foundation tests 12 passed.

The checkout search field now also adds an exact SKU or barcode match to the cart when a scanner sends Enter, then clears the field for the next scan. The visible product list remains usable for name search and manual selection. Verification after this change: typecheck and lint exit 0; both test suites pass (12 each).

Build investigation: setting Next.js `webpackBuildWorker: false` allowed webpack compilation and TypeScript checks to finish, but static page generation still failed with `EPERM` creating `.next-production/server/app/_global-error.segments/_global-error`. Enabling worker threads then failed during compilation while creating `.next-production/server/app/register`. Both temporary experimental config changes were reverted because neither produced a complete build and they would add environment-specific behavior. The build is still not verified; the underlying Next.js worker/filesystem issue remains.

Catalog search now offers separate name-contains, SKU, and barcode matching modes. Search mode is preserved across pagination, and SKU/barcode lookups are case-insensitive exact matches. Typecheck and lint pass. No Supabase admin-invite capability is connected, so email invitations remain deferred rather than adding an unsafe service-role path.

## Current Supabase advisor review

- Health advisor: no findings.
- Security advisor: leaked-password protection is disabled; this is an Auth dashboard setting, and the connected database integration does not provide a control for it.
- Security advisor: 17 signed-in-callable `SECURITY DEFINER` functions are flagged. They are intentional transaction endpoints used by the app, with explicit role/branch checks and restricted grants. Review these again before production; do not remove `EXECUTE` without replacing the app's data workflows.
- Performance advisor: 21 foreign keys are missing covering indexes, and 10 indexes are marked unused on this early, low-traffic project. These are informational; assess query patterns before adding indexes or dropping any.

The team access form now explains that entering an existing member's confirmed email updates their role and replaces their branch assignments.

## Next work

1. Complete an authenticated browser walkthrough of invitations and category editing. The webpack production build now succeeds; the default Turbopack worker still fails in this environment.
2. Exercise authentication, checkout, refunds, purchasing, permissions, and transfers against the Supabase project using an authorized test account.
3. Continue remaining operational usability work, including staff invitations/branch assignment.
4. Refresh security/performance advisories and document what remains before any production deployment.

---

The checkpoint below records earlier implementation history and should be read with the current checkpoint above.

## Phase

Day 1 foundation, initial Day 2 authentication/onboarding, and Day 3 catalog/inventory source.
No phase is accepted as complete until runtime and database checks pass.

## Implemented

- New independent project and local Git repository.
- Next.js/TypeScript/Tailwind/ESLint/Vitest/Playwright configuration.
- Responsive welcome/setup, registration, login, onboarding, protected workspace, error and missing-page screens.
- Light/dark styles follow system preference.
- Supabase SSR configuration, session cookie refresh, server-verified authentication and fail-closed unconfigured state.
- Server-side credential and business-name validation.
- Atomic owner/business/branch onboarding migration with retry protection and audit record.
- Tenant/branch RLS, composite foreign keys, read-only ordinary grants and restricted bootstrap functions.
- Catalog/inventory schema foundation; product costs isolated from cashier-readable catalog.
- Central role permissions; owners cannot become platform administrators through this model.
- Exact integer money calculations and documented rounding.
- Unit, browser and database test source.
- Central server workspace resolution selects the earliest active membership consistently and never takes authority from a browser-supplied organization ID.
- Catalog name search, 25-item pagination, category creation, product creation/editing and archival/restoration UI and server actions.
- Branch stock views, reasoned stock adjustments, latest 25 movement records, and role-limited product cost access.
- Second SQL migration: database permission map, catalog RPCs and atomic stock adjustment with row locks, idempotency payload checks, inventory ledger and audit records.
- Additional SQL test source for cross-tenant writes/references, cashier cost visibility, forbidden direct writes, duplicate adjustments, negative-stock rollback and archived products.
- Atomic checkout schema and function in Supabase: sales, snapshot line items, payment, invoice sequence, idempotency and locked stock deduction. A follow-up migration adds a stock ledger row for every sale item.
- Sales history with PKT date filters, invoice details and thermal receipt printing.
- Refund database workflow: partial item quantities, cumulative quantity guards, idempotency, refund audit records and optional restocking.
- Tax Configuration below Team Access, with independent PRA and FBR cards, role-gated saves, sandbox/production controls, item tax classifications and disabled-tax indicators.
- Tenant-scoped authority settings, encrypted secret storage, audit records, read-only FBR connectivity checks, connection state, and unique per-sale submission tracking schema. PRA connection checks correctly remain configuration-required until an approved eIMS adapter is available.
- Checkout now calculates FBR on goods and PRA on services, snapshots each tax/classification on the sale, applies toggles independently, and preserves the existing 16% cash, 8% card and PKR 1 finalized invoice charge defaults. Refunds use immutable sale snapshots and cumulative rounding. Receipts display the separate tax amounts.
- Added rollback-only SQL integration scenarios for disabled/PRA-only/FBR-only/both-enabled taxes, refunds, tenant separation, manager access and cashier denial. These are intended for disposable databases and have not been run against live business data.
- Added test coverage for tax classification, independent toggles, credential encryption, and safe read-only FBR connection behavior.

## Evidence

- `node --version`: v24.19.0.
- `npm.cmd --version`: 11.17.0.
- `git --version`: 2.48.1.windows.1.
- `git init`: succeeded in the new folder.
- Subsequent `git branch -m main`, `git add .` and `git commit`: blocked by permission denied on `.git/HEAD.lock` and `.git/index.lock`. No commit created; source files remain intact. The session marks `.git` read-only.
- `npm.cmd install --fetch-retries=0 --fetch-timeout=20000`: failed, ENOTFOUND registry.npmjs.org.
- `node --experimental-strip-types --test tests/unit/foundation.node.test.ts`: 9 passed, 0 failed.
- Follow-up `npm.cmd run test:foundation` after catalog/inventory changes: 12 passed, 0 failed.
- Follow-up `npm.cmd install --fetch-retries=0 --fetch-timeout=15000`: still fails with ENOTFOUND registry.npmjs.org.
- Bundled dependency-runtime discovery was attempted and returned a tool error; no alternative compiler became available.
- Node syntax checks passed for all 14 non-JSX TypeScript source/test files. This is syntax validation only, not TypeScript type checking or JSX compilation.
- Latest `npm.cmd run typecheck`, `npm.cmd run lint`, and `npm.cmd run build`: pass. `npm.cmd test`: 42 passed. `npm.cmd run test:foundation`: 12 passed.
- Browser inventory is accessible; the application itself has not been opened because dependencies could not be installed.
- Supabase migration apply for `atomic_checkout`, the stock-ledger correction, `returns`, and `tax_authority_configuration` succeeded. The tax migration was first executed inside a rollback-only dry run; live application added schema/configuration rows only and did not seed products, sales or credentials.
- Supabase public-schema inventory now includes sales, sale items, payments, invoice sequences, refunds and refund items, with RLS enabled.
- Latest security advisor still reports the pre-existing `public.rls_auto_enable()` execute warning and the expected warning for authenticated execution of narrowly permission-checked RPCs; `branch_invoice_sequences` has RLS enabled without a public policy. Review these before production.
- `rg` is unavailable; file inspection used PowerShell.

## Not verified

- Browser visual/interaction checks and live tax connection tests (no tenant API credentials were supplied).
- Visual/browser behavior, registration, email confirmation, sessions and onboarding against Supabase.
- The SQL migration syntax dry run passed and live migration applied. Tax integration SQL scenarios, RLS assertions, concurrent checkout/refund behavior, and permission equivalence still need a disposable database test run.
- No Supabase/GitHub/Vercel resources created, no production services connected, no public deployment.

## Supabase connection preparation

- User supplied the new project reference `svszulwzqkdcvwhagibt`.
- Saved only its URL and publishable key in local `.env.local`; `git check-ignore .env.local` confirms exclusion.
- Did not store or use the secret key pasted in chat; advised the user to revoke/replace it.
- Read-only auth settings request failed with `ENOTFOUND`; no successful database connection or migration execution is claimed.
- Found an available Supabase integration and offered connection for migration and SQL access. Awaiting that connection before inspecting database state.

## Next work, in dependency order

1. Verify settings/checkout/receipt flows in a browser at desktop and mobile sizes.
3. Authorize/create the isolated Supabase project and new GitHub repository; apply migration and execute isolation tests in disposable test data.
4. Finish password reset, invitations, branch/staff management and authentication tests.
5. Execute catalog/inventory migrations and integration tests; verify the new UI. Add supplier and purchasing workflows, full category management and barcode/SKU search.
6. Finish password reset, invitations, branch/staff management and authentication tests.
7. Add supplier, customer association, purchasing, full tax reporting and platform data workflows.
8. Implement/validate an approved PRA eIMS/PRAL adapter and licensed FBR integration path, then add the secured submission worker, backoff/idempotency, government references/QR persistence and reconciliation UI. Do not send production invoices before official account approval and explicit production validation.
9. Run two-tenant end-to-end, concurrency and financial tests; measure performance; deploy only with authorization.

## Deliberate boundaries

No fake transactions, fake authentication or fabricated dashboard figures. Tax settings do not claim that government invoice submission is active: the integration metadata and submission ledger are prepared, but no invoice submission worker is connected.
The catalog/inventory tables cannot be mutated directly by ordinary users; the second migration introduces authorized RPCs. These remain unverified until database integration tests can run.
Money helpers are tested estimates, not a substitute for authoritative database checkout.
shadcn/ui components remain to be added when package/registry access is available.
The seven-day MVP remains incomplete and must not be represented as production-ready.


## All-business authority correction — 19 November 2026
Explicitly authorized for every tenant. Migration 20261119112625_correct_tax_authority_mapping applied:
cash/card settings now represent PRA services (16%/8%); the legacy pra_basis_points storage column now represents FBR goods GST (18%). Existing authority toggles are retained. FBR POS fee defaults to zero pending applicability; configurable under FBR. Existing sale tax snapshots and amounts remain unchanged; invoice_charge_authority distinguishes legacy fee attribution from new FBR fees.
UI settings, estimates, receipts, refunds and dashboard fee labels updated. Product classifications remain unchanged and must match the business's actual goods/services.
42 unit and 12 foundation tests pass; typecheck/lint pass. Build compiles and typechecks but fails in prerender with Windows EPERM.
Older rollback-only SQL fixtures encode the previous authority semantics and require updating before use. They were not executed.
