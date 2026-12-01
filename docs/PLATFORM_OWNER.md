# ZYRO Control Center operator guide

Phase 1 provides a private shell and identity checks. All business, billing and reporting sections are placeholders.

## Configure staging

The designated project is **pos-saas-staging**, ref `qukipuphdssqfcwujsvw`. The existing local POS environment points elsewhere. Use a separate staging deployment or local environment file. Keep the owner email server-only.

1. Verify the project is active. In the staging SQL editor inspect existing admin structures before applying the migration. Check `select table_schema,table_name from information_schema.tables where table_name ~* '(platform|super.?admin)';`. If an existing platform authority is present, reconcile it before creating another one.
2. Apply only `supabase/migrations/20261124070000_platform_owner.sql` through the confirmed staging project. Run `supabase/tests/platform_owner.sql` there. Existing tenant authorization tests remain in `supabase/tests/`.
3. Configure the staging app's existing Supabase URL, publishable key and Site URL for staging. Set `ZYRO_PLATFORM_OWNER_EMAIL` to your verified email locally and in the staging server's deployment settings. Restart the app after changing environment variables.
4. Sign in to the intended staging Auth account and confirm its email. Obtain its exact UUID from staging Authentication → Users. No public sign-in or registration path creates an owner record.

## Provision and verify

Use an operator machine with Node and PostgreSQL client tools (psql 15+). Set `NEXT_PUBLIC_SUPABASE_URL` and `ZYRO_PLATFORM_OWNER_EMAIL`. Supply the staging database connection details separately: `PGHOST`, `PGUSER`, optional `PGPORT`, `PGPASSWORD` or a libpq password file, and `PGSSLROOTCERT` pointing at the trusted Supabase database CA. Keep database credentials on the operator machine. The utility checks the Supabase project URL and the direct or pooler database host/user combination and uses verified TLS.

```sh
node scripts/platform-owner.mjs provision <verified-staging-user-uuid>
```

The operation checks the UUID and confirmed email against Auth inside the database transaction. Repeating it for the same owner is safe. A different active owner's record must first be revoked. In a separate browser session, sign in through password or Google. Complete authenticator setup privately on first use. Keep the setup key confidential. On subsequent sign-ins, enter the current TOTP. Portal operations require a verified Supabase session at AAL2. When TOTP enrollment or verification is unavailable, portal access stays closed.

Check `/platform-admin` and `/api/platform-admin/session` with the owner and with tenant-role accounts. The API returns 200 for the verified owner, 401 when signed out, and 403 for other accounts or first-factor-only sessions. The API does not return business or account records.

## Revoke or recover

```sh
node scripts/platform-owner.mjs revoke <current-staging-owner-uuid>
```

Revocation takes effect on the next protected server request. For a lost authenticator or compromised account, revoke the platform record first. Recover the Auth account through the trusted Supabase project operator, terminate existing sessions, review factors, and remove compromised factors. Wait for existing access tokens to expire before enabling access again. Keep the portal revoked during identity recovery. For an email or identity change, revoke using the old configured address, verify the replacement account and UUID, update the server configuration, then provision explicitly and enroll MFA. Do not grant platform access by assigning a tenant role.

No operator database credentials or service-role key belong in the running web app. Production rollout is a separate decision.
