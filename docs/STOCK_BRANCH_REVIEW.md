# Stock and branch access review — 19 November 2026

Implemented:
- Product creation accepts opening quantity, assigned branch, and stock source/reason. Product creation and opening stock adjustment are one database transaction.
- Manual stock adjustments require OWNER or MANAGER in both server action and database RPC. Existing stock movement and audit history are retained.
- New manager cashier invitations are limited to branches the manager currently accesses. Invitation acceptance rechecks the inviter's active role and branch assignments.
- Owners retain direct staff assignment; managers use cashier invitations without access to owner role-management tools.
- Purchasing quantity and unit-cost fields now have visible labels. Stock balances have explicit layout spacing.
- Fixed a nondeterministic credential-tampering test to alter ciphertext bytes.

Applied migrations:
20261119104126_product_opening_stock
20261119104819_manager_cashier_invitations

Verification: TypeScript and lint pass; 42 existing unit tests pass. Production build fails with the existing Windows EPERM directory-creation problem.
No authenticated two-tenant / multi-branch end-to-end test has run. The entire application has not been certified bug-free.

Schema/source findings:
Organizations support multiple branches. Branch memberships support multiple staff per branch and multiple assigned branches per staff account.
Sales, stock, refunds and payments are scoped by existing branch access RLS. Catalog definitions are shared within the business.
Outstanding: disposable-database integration tests for the new atomic stock and manager invitation paths, authenticated browser workflows, complete system audit including checkout/refund concurrency and financial reconciliation.
