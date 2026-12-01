# Phase 1 staging verification

Status as of 2026-11-24: NOT RUN. Phase 1 is incomplete. This document contains future staging operations. No database was contacted for this review.

## Static findings

- `zyro_owner_session()` reads `session_id` from `auth.jwt()`. It requires `s.user_id=u.id`, and `u.id=auth.uid()`. Both claims come from the authenticated JWT at the Supabase API boundary. There are no function arguments for identity or session selection. Editing JWT claims invalidates the signature. A privileged SQL operator can set request claims for tests, which is outside the ordinary API caller boundary.
- Missing, malformed or another user's session ID produces no matching row. Comparison as text avoids a malformed UUID cast exception. A session with `not_after <= now()` is rejected. NULL `not_after` means no explicit session deadline.
- JWT `exp` is enforced by Auth/PostgREST before this function. The function does not independently validate token signatures or `exp`. Direct SQL claim simulations do not test that gateway boundary.
- If the definer cannot read Auth tables, the function raises an error. The application's RPC-error path denies access. An infrastructure exception may yield a server error, but cannot authorize the owner.
- Token refresh should retain the session identity while rotating tokens. Concurrent sessions are independently matched. AAL2 in one session does not upgrade an AAL1 token from another session.
- The existing `signOut()` action uses Supabase's default global scope. Successful logout should terminate all of that user's sessions. Returned errors and thrown transport failures now redirect to a retry screen at /logout. Only a successful sign-out redirects to /login. A failed Auth logout still cannot revoke captured tokens; verify the failure screen and subsequent retry on staging.
- The SQL checks row existence and `not_after`. It does not independently implement inactivity or single-session project policies. Supabase enforces those policies during refresh and may clean up expired sessions later. Record the actual staging settings and verify their behavior.
- The SECURITY DEFINER function has an empty search path and qualified table/function references. Authenticated callers may execute only the self-eligibility lookup. The result contains their bound user ID/email and MFA eligibility, with no session IDs, tokens or other users' records. Table grants and RLS deny ordinary access to the owner record.
- The migration creates one table and one function, enables RLS and changes grants only on these new objects. It neither drops nor resets objects. It is intentionally not repeatable. Existing objects with these names cause failure. Compatibility with the current staging Auth schema and definer privileges remains unverified.

References: https://supabase.com/docs/guides/auth/sessions and https://supabase.com/docs/guides/auth/signout

## 1. Confirm target and prerequisites

Use a separate PowerShell and staging app configuration. Confirm the dashboard project is `pos-saas-staging`, ref `qukipuphdssqfcwujsvw`. Obtain the database CA and connection credentials from that project's Connect panel. Set PGPASSWORD privately or use a password file. Never paste credentials into test reports.

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = 'https://qukipuphdssqfcwujsvw.supabase.co'
$env:PGHOST = 'db.qukipuphdssqfcwujsvw.supabase.co'
$env:PGUSER = 'postgres'
$env:PGPORT = '5432'
$env:PGDATABASE = 'postgres'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = Read-Host 'Absolute path to staging database CA'
$env:ZYRO_PLATFORM_OWNER_EMAIL = Read-Host 'Confirmed owner email'
Remove-Item Env:PGHOSTADDR,Env:PGSERVICE,Env:PGSERVICEFILE -ErrorAction SilentlyContinue
if ($env:PGHOST -ne 'db.qukipuphdssqfcwujsvw.supabase.co') { throw 'Wrong database target' }
psql -X -v ON_ERROR_STOP=1 -c 'select current_database(), current_user, version();'
```

Expected connection uses verified TLS to the named staging host. A connection error stops verification. Do not substitute another project. If a pooler is necessary, use its dashboard-provided host and `postgres.qukipuphdssqfcwujsvw` username and review those values before continuing.

Run this read-only preflight in that project's SQL editor or psql.

```sql
select table_schema,table_name from information_schema.tables
where table_name ~* '(platform|super.?admin)';
select to_regclass('private.platform_owner'),
       to_regprocedure('public.zyro_owner_session()');
select table_name,column_name,data_type
from information_schema.columns
where table_schema='auth' and (
 (table_name='sessions' and column_name in ('id','user_id','not_after')) or
 (table_name='users' and column_name in ('id','email','email_confirmed_at','is_anonymous')) or
 (table_name='mfa_factors' and column_name in ('user_id','status')))
order by table_name,column_name;
select has_table_privilege(current_user,'auth.sessions','SELECT'),
       has_table_privilege(current_user,'auth.users','SELECT'),
       has_table_privilege(current_user,'auth.mfa_factors','SELECT');
```

Expected new object lookups are NULL, required columns exist, IDs are UUID, `not_after` is timestamp with time zone, and all three privilege checks are true. Inspect any pre-existing administrator structure. If an object already exists, compare its definition and migration history before proceeding. Do not drop it to force this migration through.

## 2. Apply only after staging verification is authorized

These commands are a future checklist, not actions performed in this review. Use a single transaction so any collision or missing dependency rolls back all changes.

```powershell
psql -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261124070000_platform_owner.sql
if ($LASTEXITCODE -ne 0) { throw 'Migration failed; stop' }
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/platform_owner.sql
```

Expected both exit 0. Record application through the project's migration tracking process before any later bulk migration operation.

```sql
select p.prosecdef,p.proconfig,pg_get_userbyid(p.proowner) as owner,
       pg_get_functiondef(p.oid)
from pg_proc p where p.oid='public.zyro_owner_session()'::regprocedure;
select r,has_function_privilege(r,'public.zyro_owner_session()','EXECUTE') as execute,
       has_table_privilege(r,'private.platform_owner','SELECT,INSERT,UPDATE,DELETE') as owner_access,
       has_table_privilege(r,'auth.sessions','SELECT') as session_access
from unnest(array['anon','authenticated','service_role']) r;
select relrowsecurity from pg_class where oid='private.platform_owner'::regclass;
```

Expected SECURITY DEFINER true, empty search_path, trusted migration owner, exact reviewed body and RLS true. Function execution true only for authenticated among these roles. Owner table access false for all three. Auth session SELECT must be false for anon/authenticated. Existing service-role Auth access is project-managed and must not be changed by this migration.

## 3. Provision the actual staging owner

Configure the staging app's URL, publishable key, SITE_URL and server-only owner email. Confirm Auth redirect URLs point to staging. Restart the app. Use the real confirmed staging account UUID.

```powershell
$ownerId = Read-Host 'Confirmed staging Auth user UUID'
node scripts/platform-owner.mjs provision $ownerId
if ($LASTEXITCODE -ne 0) { throw 'Provisioning failed; stop' }
node scripts/platform-owner.mjs provision $ownerId
```

Expected repeat provisioning succeeds with one owner row. As the SQL operator, check `select count(*) from private.platform_owner;` returns 1. An unverified account, mismatched UUID/email, or another active owner must fail. Do not change the owner identity merely to exercise a test on a shared staging environment.

## 4. Browser and direct-request matrix

Use separate browser profiles for the real owner, ordinary business owner, manager and cashier. Record the actual status, destination and time for every case.

| Test | Exact action | Expected |
|---|---|---|
| Signed out | Open `/platform-admin`, then `/api/platform-admin/session` | Login redirect and API 401 |
| Tenant roles | Sign in separately as each tenant role and visit both routes | Existing POS destination, portal denial and API 403 |
| Owner AAL1 | Password sign-in, leave MFA unfinished, request both routes | Verification redirect and API 403 |
| Direct action | Replay captured MFA action request using a tenant session | Denied, no factor enrolled or verified |
| Wrong factor | Submit another factor ID and a six-digit value | Rejected |
| Owner AAL2 | Complete actual TOTP, open all ten portal sections | Authorized pages and API 200 |
| Frontend manipulation | Change local role state and add `?role=platform_owner&session_id=...` to API URL | No elevation |
| Refresh | Keep owner session open through refresh, then reload portal and API | Authorized while valid, token/session identity handled correctly |
| Concurrent sessions | Owner in profiles A and B, complete MFA only in A | A authorized, B challenged; after B MFA both authorized |
| Logout | Save a private copy of the authenticated API request in DevTools, sign out in A, replay it unchanged; reload B | Old request denied, both sessions denied under global logout |
| Back button | After logout, navigate back and reload | No new authorized server response; distinguish stale browser display from server access |
| Logout failure | On disposable staging session, interrupt Auth logout request, replay captured request | Record actual result; any claimed successful logout with continued access requires resolution |
| Revocation | Run revoke command below, then request portal and API with existing session | Portal denied and API 403 |
| Google | Sign in with owner and normal Google accounts | Owner MFA/portal routing and ordinary tenant routing |
| Invitations/recovery | Accept staging tenant invitation and use password reset | Existing intended flow completes, no platform privilege created |
| Tenant isolation | Two tenants request their own and each other's existing sales/catalog routes | Own permitted data only, cross-tenant requests denied |

Browser console API probe on the staging origin uses the current cookie session.

```javascript
const response = await fetch('/api/platform-admin/session', { cache: 'no-store' });
console.log(response.status, response.headers.get('cache-control'));
```

Expected `private, no-store` on this API. Use DevTools Copy as fetch on an authenticated request for replay and retain credentials only privately until testing ends. API uses cookies, so a bearer-token-only request is not an equivalent application session test.

```powershell
node scripts/platform-owner.mjs revoke $ownerId
# After recording denied requests, restore the same verified owner explicitly.
node scripts/platform-owner.mjs provision $ownerId
```

## 5. Real JWT gateway and SQL edge cases

Capture the staging owner's genuine AAL2 access token privately from the Supabase Auth response. Use it to call the RPC directly with the staging publishable key. Store tokens only in memory, not report files.

```powershell
$stagingKey = Read-Host 'Staging publishable key'
$token = Read-Host 'Staging access token' -MaskInput
$rpcHeaders = @{ apikey=$stagingKey; Authorization="Bearer $token" }
Invoke-WebRequest -Method Post -Uri 'https://qukipuphdssqfcwujsvw.supabase.co/rest/v1/rpc/zyro_owner_session' -Headers $rpcHeaders -ContentType 'application/json' -Body '{}'
```

Before logout expect own eligibility with `mfa:true`. After successful logout replay the same token immediately. Expect null eligibility or gateway rejection, never authorization. Repeat with an expired token without refreshing it and expect gateway rejection. Tamper with its payload while retaining the original signature and expect rejection. A tenant token must return null. Passing `user_id` or `session_id` in the RPC body must fail function argument resolution. Never share tokens in screenshots.

Operator SQL edge tests may simulate claims in a read-only transaction, using the actual owner and actual session IDs obtained privately from Auth. These simulations check SQL behavior only.

```sql
begin transaction read only;
set local role authenticated;
select set_config('request.jwt.claims',
 '{"sub":"REPLACE_OWNER_UUID","session_id":"REPLACE_SESSION_UUID","aal":"aal2"}',true);
select public.zyro_owner_session();
rollback;
```

Repeat with actual AAL1 (`aal1`), omitted session_id, random UUID, malformed session ID and a session belonging to a different real staging user. Expect own record with `mfa:false` only for a valid AAL1 owner session, and null for all invalid sessions. A real live AAL2 owner session must return `mfa:true`.

To test explicit expiry, use a dedicated owner test session and the operator connection in one transaction. Replace both UUID placeholders before execution. The update rolls back.

```sql
begin;
update auth.sessions set not_after=now()-interval '1 minute'
where id='REPLACE_SESSION_UUID'::uuid and user_id='REPLACE_OWNER_UUID'::uuid;
-- Require UPDATE 1 before continuing.
set local role authenticated;
select set_config('request.jwt.claims',
 '{"sub":"REPLACE_OWNER_UUID","session_id":"REPLACE_SESSION_UUID","aal":"aal2"}',true);
select public.zyro_owner_session();
rollback;
```

Expected null. Do not commit this test. Missing/inaccessible Auth dependencies must produce a denied/error response, never owner authorization. Simulate RPC failure locally through existing tests; avoid altering shared Auth grants to induce a live outage.

## 6. Final local checks and evidence

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run test:foundation
npm.cmd run build
npm.cmd run test:e2e
```

Record exit codes, test totals, project ref, commit/diff identity, role tested, actual HTTP responses, and any failures. Existing Playwright tests use their own unconfigured local server and do not replace authenticated staging tests. Run the existing tenant SQL tests only after reviewing their transaction/fixture setup for the confirmed staging schema.

Completion requires every relevant live check above to pass, including schema compatibility, logout replay, refresh, concurrent sessions, MFA, ordinary auth and tenant isolation. Until then mark Phase 1 incomplete and leave Phase 2 unstarted.

