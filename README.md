# ZYRO

ZYRO is a multi-tenant point of sale platform for Pakistan. Project location: `D:\Usman\POS SaaS V2`.
No previous POS code, credentials or databases are used.

## Current state

The MVP workflows are implemented in source: authentication and onboarding, catalog and inventory,
checkout, sales and receipts, refunds, customers, purchasing, branch settings, staff invitations, stock
transfers, and PRA/FBR tax configuration. The tax feature is **in progress and not production-ready**:
the official invoice submission worker and PRA adapter do not yet exist, and tenant-separated database
integration tests have not been run.

Latest verification on 19 November 2026: `npm.cmd run typecheck` and `npm.cmd run lint` pass;
`npm.cmd test` passes 42 tests; `npm.cmd run test:foundation` passes 12 tests. A webpack production
build for 24 routes succeeded before the latest dashboard tax-summary update. Builds after that
update failed with Windows `EPERM` while creating generated route directories, including when using
a fresh local output folder, so the updated dashboard has not yet passed a full production build.
The app has not been visually verified in browser this session.

## Local commands

Requires Node.js 22+ and npm. Node.js 24.19.0 is installed on this computer.

```powershell
npm.cmd install
npm.cmd run test:foundation
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

The server binds to loopback only. No credentials are necessary to render the landing page.
Account actions require Supabase configuration. No fake login or demo sales.
The lockfile is present. Use the webpack command above for the verified production build in this environment.

## Supabase status and setup

The connected project `POS-SaaS-V2` (`svszulwzqkdcvwhagibt`) has 21 recorded migrations through
`20261119102810_tax_dashboard_summary.sql`. The tax migration and follow-up passed a
rollback-only SQL execution first, then applied to the live schema. The existing tenant received
only PRA/FBR configuration metadata defaults; no products, sales, invoice credentials or test invoices
were inserted.

For a separate, fresh Supabase project, copy `.env.example` to `.env.local` and use that new project's
URL and publishable key. Never put a service-role key in browser variables or use one for ordinary
operations. Enable email confirmation and configure the project's Site URL and redirect URLs for the
local application. The initial registration flow uses Supabase's confirmation link, followed by
password sign-in. Password recovery is implemented in source but has not been verified against email
delivery. Owners can create a single-use, email-bound invitation link, assign a role and branches, and revoke a pending link. The owner shares the link directly; automated invitation email delivery is not implemented.

Latest Supabase health scan had no findings. The security advisor reports leaked-password protection
disabled and 23 authenticated permission-checked `SECURITY DEFINER` functions. The credentials table
has no direct access policy and is accessible only through permission-checked RPCs. Review existing
advisor warnings before production. The performance advisor reports 22 remaining unindexed foreign
keys across the project and 10 currently unused indexes requiring workload review.

`supabase/tests/foundation.sql` and `supabase/tests/catalog_inventory.sql` are rollback-only SQL integration suites for a disposable test database.
They have not been run. Execute each with a PostgreSQL client and stop on the first error.
Browser setup tests expect an unconfigured environment; run `npm.cmd run test:e2e` after Playwright browser installation.

## Architecture

- Next.js App Router, React, TypeScript and Tailwind; Lucide icons.
- Official Supabase SSR client with verified server user, cookie refresh and no shared authenticated cache.
- Zod on server actions; PostgreSQL RLS plus composite tenant foreign keys.
- Membership-based organization access; owner sees all active branches, other roles require explicit branch assignments.
- Bootstrap is an atomic RPC; direct table writes are denied. Every privileged function fixes its search path and restricts execute grants.
- Integer minor units with BigInt for UI calculations; checkout independently recalculates inside a database transaction.
- PKR-only initial currency. PRA services: cash 16%, card 8%. FBR goods GST: 18%. FBR POS service fee: opt-in where applicable, per the user-provided requirements. No government integration or legal compliance claim.
- Tax Configuration stores PRA and FBR settings independently per tenant. FBR is calculated on goods; PRA is calculated on services; item classifications are snapshotted per sale. Authority mapping corrected for all businesses on 19 November 2026: PRA service rates 16% cash/8% card; FBR goods GST 18%; POS service fee defaults to zero until applicable. Tokens are encrypted on the server and never sent back to the browser.
- FBR connection testing performs only an authenticated read-only reference request. PRA needs an approved eIMS/PRAL adapter. Government invoice submission, retry worker, and reconciliation are not yet implemented, so the POS does not claim fiscal submission compliance.
- The workspace dashboard reports today's finalized FBR goods tax, PRA services tax, and POS fees / legacy charges from immutable sale snapshots, through a database-side aggregate that retains branch-level RLS.
- One active business membership per recipient is required when accepting a staff invitation in this initial workspace flow.

See `docs/PROGRESS.md` for completed work, blockers and next steps.

## Catalog and inventory source

The protected workspace links to `/workspace/catalog`. It provides name, exact SKU, and exact barcode
search modes,
25-row pagination, active/archived views, product creation/editing, categories, cost prices
for authorized roles, archival/restoration, branch stock and recent movements.
Product detail pages show only the authenticated user's accessible branches.
Product forms load the first 500 categories and support an organization-scoped search across the full category list. Edit forms retain the current category even when it falls beyond the first 500.

Stock adjustments require a non-zero whole-unit delta and a reason. The RPC locks the
stock row, validates bounds and commits stock, movement and audit records together.
A fixed request key survives retries; after a confirmed success, the user explicitly
starts a new adjustment. Reusing a key for different data is rejected.
This is implemented source, not a claim of verified database concurrency behavior.


## ZYRO email identity

The app requests signup confirmation and password recovery from Supabase Auth. The hosted project's **Authentication → Email Templates** controls their delivered content. Staff invitations use private links shared by the inviter.

| Supabase template | Subject | HTML body | Plain-text counterpart |
| --- | --- | --- | --- |
| Confirm signup | Confirm your ZYRO account | [confirmation.html](supabase/templates/confirmation.html) | [confirmation.txt](supabase/templates/confirmation.txt) |
| Reset password | Reset your ZYRO password | [recovery.html](supabase/templates/recovery.html) | [recovery.txt](supabase/templates/recovery.txt) |

Publish the HTML bodies and subjects to the corresponding hosted templates. The text files are available for providers that accept a separate plain-text part. Both versions use Supabase's confirmation link, which carries the existing verification or recovery redirect. The logo loads from the app's public brand directory under the configured Site URL.

For custom SMTP, use **ZYRO** as the sender display name with the company's verified sending address. Configure the sending provider's DNS records for that domain and check a delivered confirmation and recovery message. Set the production app origin in SITE_URL and confirm the Supabase Site URL points to the deployed app. Google OAuth consent-screen branding is managed separately in the connected Google project.
