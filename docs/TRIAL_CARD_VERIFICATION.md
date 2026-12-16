# Safepay card verification for Starter trials

New Starter trial registrations create their account and first business location, then go to `/trial-card`. The owner submits contact details and consents to saving a card. Safepay's hosted instrument checkout performs zero-amount PKR account verification. The trial starts after ZYRO fetches the provider's tracker and wallet, confirms the matching completed verification and saved payment method, and atomically records confirmation and starts the trial. A user can resume or check the verification again from Billing. No automatic charge is scheduled when the trial ends.

## Deployment

Coordinate the application release and the migration `supabase/migrations/20261215040000_trial_card_verification.sql`. It disables automatic enrollment on new organization creation and requires a verified card for tenant-started trials. Existing subscriptions are not modified. Apply and validate the migration in staging before rolling out the app to production; the old application cannot complete new trial enrollment after the migration alone.

The integration uses the existing sandbox configuration: `SAFEPAY_ENVIRONMENT=sandbox`, `SAFEPAY_SANDBOX_API_KEY`, `SAFEPAY_SANDBOX_SECRET_KEY`, `SITE_URL`, and `ZYRO_BILLING_INGEST_SECRET`. The last secret must match the digest registered through the platform billing settings. Do not put these keys in browser-visible environment variables. Production Safepay processing is deliberately not enabled by this change.

## Sandbox acceptance checks

- Start Free Trial from the homepage, register and confirm your email, and create the business. The workspace should remain gated before verification.
- Open Safepay from the card page, verify with a published Safepay sandbox test card, and return to ZYRO. Check that the wallet contains a saved card and the configured trial period starts at confirmation, not registration.
- Cancel, use a declined test card, or revisit the return URL without success. No trial should start. Resume or check status from Billing.
- Verify that a second successful return cannot restart the trial. Try a different owner's tracker and a direct trial RPC without verification; both must be denied.
- Start a paid subscription manually after trial activation. The saved Safepay shopper should be attached to its checkout. No charge happens until the owner chooses to pay.

Local verification: `npm run test`, `npm run test:sql`, `npm run typecheck`, `npm run build`. The SQL harness uses disposable in-memory PostgreSQL. A real Safepay-hosted checkout still needs acceptance testing with the project's sandbox credentials and deployed callback URL.
