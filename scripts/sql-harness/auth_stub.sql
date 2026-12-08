create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, last_sign_in_at timestamptz,
 created_at timestamptz not null default now(), is_anonymous boolean default false, banned_until timestamptz,
 raw_user_meta_data jsonb default '{}'::jsonb, phone text, updated_at timestamptz, encrypted_password text);
create table auth.sessions (id uuid primary key, user_id uuid references auth.users(id) on delete cascade, not_after timestamptz, created_at timestamptz default now(), updated_at timestamptz, aal text, user_agent text, ip inet, refreshed_at timestamp);
create table auth.mfa_factors (id uuid primary key, user_id uuid references auth.users(id) on delete cascade, status text, factor_type text, created_at timestamptz default now());
create table auth.audit_log_entries (instance_id uuid, id uuid primary key, payload json, created_at timestamptz, ip_address varchar(64) default '');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role', 'anon') $$;
grant usage on schema auth to authenticated, anon, service_role;
grant usage on schema public to authenticated, anon, service_role;
grant execute on all functions in schema auth to authenticated, anon, service_role;
