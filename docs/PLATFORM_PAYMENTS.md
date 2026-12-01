# ZYRO Platform Owner payment reports

The `/platform-admin/payments` section is an internal register for **reported external payments to ZYRO for an assigned paid subscription**. It is separate from `public.payments`, which records customer purchases at tenant POS terminals. A report is not a verified settlement, subscription invoice, or payment gateway event.

The owner must inspect the external bank or cash receipt independently before entering the business ID, method, external reference and PKR amount. The record is marked **Reported · unverified**. No RPC in this module activates, renews or changes any subscription, triggers a charge, or adds a tenant-facing payment. Duplicate active external references for a payment method are rejected. An incorrect record can be retracted with a reason; the original, recorder, retraction timestamp, and retracting actor remain stored. Retraction permits a corrected report to use the reference again.

The migration `20261130233749_platform_payment_reports.sql` was applied to main project `svszulwzqkdcvwhagibt` after the Free-plan and platform directory migrations. It adds a private table with RLS, no direct authenticated grants, and three public RPCs that each independently require `private.subscription_admin()` (verified platform identity and MFA). The private table contains no provider credentials. The business owner billing portal and POS sales flows are unchanged.

Local unit tests exercise owner checks, decimal-to-minor-unit conversion, invalid inputs, duplicate handling, pagination, and retraction confirmation. The SQL authorization fixture in `supabase/tests/platform_payment_reports.sql` has **not** been executed. It requires a disposable isolated database; it must never be run against production. Live authenticated browser authorization, database authorization tests, and a successful production build remain outstanding. No report records were created by deployment.

Future settlement integration needs an independently verifiable bank or payment-provider signal, reconciliation, lifecycle decisions, and proper ZYRO billing invoices. Do not treat these reports as received revenue or activate paid access from them.
