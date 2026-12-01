# ZYRO Control Center sections

## Deployment (main project, 2026-12-01)

The `platform_activity` migration was applied to project `svszulwzqkdcvwhagibt` and recorded as `20261201000110_platform_activity.sql`. It creates `private.platform_admin_events`, three audit triggers for plan and trial changes, two indexes for owner-wide activity reads, and an owner-only `public.platform_activity` RPC. Local and remote migration filenames were aligned. The existing 22 tenant audit records were retained. No plan, trial, payment or invoice records were created during this change. The verified database backup predates this deployment; restoration has not been tested.

## Pages

- **Overview**: shows real business, subscription, plan and activity counts through owner-only reads. Unavailable queries display unavailable rather than zero.
- **Plans and Pricing**: existing server-authorized plan RPC, with a clearer editor for approved prices, publishing, features and limits. No prices or plan names are prefilled as real commercial data.
- **Trial Configuration**: shows the actual enabled status, duration and eligible published paid plans. The existing owner-authorized action validates changes; historical trials retain their dates.
- **Settings**: reads the actual owner identity, current trial configuration and plan count. Credential-bearing external settings remain outside the app.
- **Audit Logs**: combines existing tenant operations, subscription events and payment-report events with future platform plan/trial changes. All reads use a bounded, independently owner-authorized RPC. Platform event details are not returned to tenant roles.
- **Invoices**: shows the actual billing readiness state. ZYRO has no issued subscription-invoice model or verified payment workflow, so this page does not present tenant POS receipts as platform billing invoices.
- **Revenue Analytics**: shows actual assigned paid-interval and unverified payment-report counts, while withholding revenue totals until independently verified settlements are stored. Subscription status and owner-entered payment reports are not evidence of money received.

## Verification and limits

Local `npm.cmd test` passed 176/176, `npm.cmd run test:foundation` passed 12/12, TypeScript and ESLint passed. The migration was applied atomically using the Supabase migration API. Read-only catalog checks found 34 recorded migrations, RLS enabled, no direct authenticated table read grant, the owner-only RPC and three triggers; 22 earlier workspace audit records were retained. An unauthenticated SQL call returned `42501 Platform owner required`. The production build failed with the established Windows `EPERM` error while creating `.next-production/server/app/logout`. Playwright browser assertions were not repeated because the Chromium executable was confirmed missing in the previous pass. The owner browser session, PostgREST schema visibility, SQL contention fixtures and end-to-end rendering still require a live authenticated test. Do not claim billing invoices or revenue analytics are complete until verified payment, invoice issuance and reconciliation are built.

A PostgREST schema-reload notification was sent after deployment; an authenticated owner browser response is still required to confirm the new RPC is visible through the API. Local and remote migration histories match exactly at 34 versions.
