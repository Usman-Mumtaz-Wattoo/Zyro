-- ZYRO Control Center: platform console core.
-- Extends the existing platform-owner foundation (private.platform_owner,
-- private.subscription_admin, private.platform_admin_events). No tenant data is
-- rewritten. Every new RPC is SECURITY DEFINER, has an empty search_path and
-- independently re-checks platform authority (verified owner + AAL2).
begin;

-- ---------------------------------------------------------------------------
-- 1. Platform administrator roles (prepared for future administrators)
-- ---------------------------------------------------------------------------
create table private.platform_admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('SUPER_ADMIN','BILLING_ADMIN','SUPPORT_ADMIN','ANALYST','SECURITY_AUDITOR')),
  active boolean not null default true,
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table private.platform_admin_roles enable row level security;
revoke all on private.platform_admin_roles from public, anon, authenticated, service_role;

-- Permission matrix. The verified platform owner is always SUPER_ADMIN.
create function private.platform_role_allows(p_role text, p_permission text)
returns boolean language sql immutable set search_path = '' as $$
  select case p_role
    when 'SUPER_ADMIN' then true
    when 'BILLING_ADMIN' then p_permission = any(array['platform.read','billing.read','billing.write','subscriptions.read','subscriptions.write','plans.read','plans.write','businesses.read','analytics.read'])
    when 'SUPPORT_ADMIN' then p_permission = any(array['platform.read','businesses.read','businesses.write','users.read','users.write','subscriptions.read','billing.read'])
    when 'ANALYST' then p_permission = any(array['platform.read','analytics.read','businesses.read','subscriptions.read','billing.read','plans.read'])
    when 'SECURITY_AUDITOR' then p_permission = any(array['platform.read','audit.read','users.read','businesses.read'])
    else false end
$$;

-- Server-side permission check used by every console RPC.
create function private.platform_can(p_permission text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  if private.subscription_admin() then return true; end if;
  -- Additional administrators require the same live-session protection as the owner.
  if coalesce(auth.jwt()->>'aal','') <> 'aal2' then return false; end if;
  if not exists (
    select 1 from auth.sessions s join auth.users u on u.id = s.user_id
    where s.id::text = auth.jwt()->>'session_id' and s.user_id = auth.uid()
      and (s.not_after is null or s.not_after > now())
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous, false)
  ) then return false; end if;
  select role into r from private.platform_admin_roles
   where user_id = auth.uid() and active and revoked_at is null;
  if r is null then return false; end if;
  if not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then return false; end if;
  return private.platform_role_allows(r, p_permission);
end$$;
revoke all on function private.platform_role_allows(text,text), private.platform_can(text) from public, anon, service_role;
grant execute on function private.platform_can(text) to authenticated;

create function private.platform_require(p_permission text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.platform_can(p_permission) then
    raise exception 'Platform permission required' using errcode = '42501';
  end if;
end$$;
revoke all on function private.platform_require(text) from public, anon, service_role;
grant execute on function private.platform_require(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Audit log: richer, append-only platform events
-- ---------------------------------------------------------------------------
alter table private.platform_admin_events
  add column organization_id uuid references public.organizations(id),
  add column resource_type text,
  add column severity text not null default 'info' check (severity in ('info','notice','warning','critical')),
  add column reason text check (reason is null or length(reason) <= 500),
  add column ip_address text check (ip_address is null or length(ip_address) <= 64),
  add column user_agent text check (user_agent is null or length(user_agent) <= 300);
create index platform_admin_events_org on private.platform_admin_events(organization_id, created_at desc) where organization_id is not null;
create index platform_admin_events_severity on private.platform_admin_events(severity, created_at desc);

create function private.platform_events_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Platform audit events are append-only' using errcode = '42501';
end$$;
create trigger platform_events_append_only before update or delete on private.platform_admin_events
  for each row execute function private.platform_events_append_only();
create trigger platform_events_no_truncate before truncate on private.platform_admin_events
  for each statement execute function private.platform_events_append_only();

-- Request metadata forwarded by the ZYRO server (x-zyro-client-ip / x-zyro-user-agent).
create function private.request_header(p_name text) returns text language sql stable set search_path = '' as $$
  select left(nullif(btrim(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> p_name), ''), 300)
$$;

create function private.platform_log(
  p_event text, p_resource_type text, p_entity uuid, p_org uuid,
  p_severity text default 'info', p_reason text default null, p_details jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into private.platform_admin_events(actor_id, event, entity_id, organization_id, resource_type, severity, reason, details, ip_address, user_agent)
  values (auth.uid(), p_event, p_entity, p_org, p_resource_type, coalesce(p_severity,'info'), nullif(btrim(p_reason),''),
    coalesce(p_details,'{}'::jsonb), left(private.request_header('x-zyro-client-ip'),64), private.request_header('x-zyro-user-agent'));
end$$;
revoke all on function private.platform_events_append_only(), private.request_header(text),
  private.platform_log(text,text,uuid,uuid,text,text,jsonb) from public, anon, authenticated, service_role;

-- Owner session events recorded by the app after verification (login / MFA / logout).
create function public.platform_record_session_event(p_event text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_event not in ('admin.session_verified','admin.mfa_verified','admin.logout') then
    raise exception 'Invalid session event' using errcode = '22023'; end if;
  if p_event = 'admin.mfa_verified' then
    -- First-factor sessions may record their own successful step-up only once AAL2 is reached.
    if not private.subscription_admin() then raise exception 'Platform owner required' using errcode = '42501'; end if;
  elsif not private.platform_can('platform.read') then
    raise exception 'Platform permission required' using errcode = '42501';
  end if;
  -- Avoid flooding: one verified-session event per 10 minutes per actor.
  if p_event = 'admin.session_verified' and exists (select 1 from private.platform_admin_events
      where actor_id = auth.uid() and event = p_event and created_at > now() - interval '10 minutes') then return; end if;
  perform private.platform_log(p_event, 'session', null, null, 'info', null, '{}'::jsonb);
end$$;

-- Any signed-in non-administrator who reaches the console is recorded (rate limited).
create function public.platform_record_access_denied() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.platform_can('platform.read') then return; end if;
  if exists (select 1 from private.platform_admin_events where actor_id = auth.uid()
      and event = 'security.unauthorized_access' and created_at > now() - interval '5 minutes') then return; end if;
  perform private.platform_log('security.unauthorized_access', 'session', null, null, 'warning', null, '{}'::jsonb);
end$$;
revoke all on function public.platform_record_session_event(text), public.platform_record_access_denied() from public, anon, service_role;
grant execute on function public.platform_record_session_event(text), public.platform_record_access_denied() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Platform settings (non-secret configuration only)
-- ---------------------------------------------------------------------------
create table private.platform_settings (
  section text primary key check (section in ('general','branding','security','notifications','billing','payments','tax','legal','trials','email','operations')),
  value jsonb not null default '{}'::jsonb check (jsonb_typeof(value) = 'object' and pg_column_size(value) < 65536),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table private.platform_settings enable row level security;
revoke all on private.platform_settings from public, anon, authenticated, service_role;
insert into private.platform_settings(section, value) values
  ('general', '{"platform_name":"ZYRO","default_language":"en","default_timezone":"Asia/Karachi","default_currency":"PKR","date_format":"DD MMM YYYY"}'),
  ('branding', '{"email_footer":"ZYRO — Point of sale for growing businesses."}'),
  ('security', '{"session_timeout_minutes":720,"inactivity_timeout_minutes":60,"password_min_length":8,"login_attempt_limit":5,"lockout_minutes":15}'),
  ('notifications', '{"new_business":true,"new_subscription":true,"payment_success":true,"payment_failure":true,"refund":true,"trial_expiration":true,"cancellation":true,"security_alert":true,"system_error":true}'),
  ('billing', '{"default_currency":"PKR","supported_currencies":["PKR"],"grace_days":7,"proration":true,"renewal_notice_days":7,"invoice_due_days":7,"invoice_prefix":"ZY","retry_attempts":3,"retry_interval_days":3,"refund_policy":"Refunds are reviewed individually."}'),
  ('payments', '{"safepay_enabled":true}'),
  ('tax', '{"enabled":false,"label":"Sales tax","rate_bps":0,"inclusive":false,"jurisdiction":"","registration_number":""}'),
  ('legal', '{}'),
  ('trials', '{"require_payment_method":false,"auto_convert":false,"grace_days":0,"expiration_behavior":"RESTRICT","max_extension_days":30,"notify_started":true,"notify_7_days":true,"notify_3_days":true,"notify_1_day":true,"notify_expired":true,"notify_converted":true}'),
  ('email', '{}'),
  ('operations', '{"maintenance_mode":false,"registrations_enabled":true,"maintenance_message":""}');

create function private.setting(p_section text, p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value -> p_key from private.platform_settings where section = p_section
$$;
revoke all on function private.setting(text,text) from public, anon, authenticated, service_role;

create function public.platform_settings_read() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('platform.read');
  return coalesce((select jsonb_object_agg(section, jsonb_build_object('value', value, 'updated_at', updated_at)) from private.platform_settings), '{}'::jsonb);
end$$;

create function public.platform_settings_save(p_section text, p_value jsonb, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare previous jsonb; cleaned jsonb := p_value; k text;
begin
  perform private.platform_require('settings.write');
  if p_section is null or jsonb_typeof(p_value) is distinct from 'object' or pg_column_size(p_value) > 60000 then
    raise exception 'Invalid settings payload' using errcode = '22023'; end if;
  -- Secrets never belong in this table.
  for k in select jsonb_object_keys(p_value) loop
    if k ~* '(password|secret|token|api_key|private_key)' then
      raise exception 'Secrets cannot be stored in platform settings' using errcode = '22023'; end if;
  end loop;
  -- Mandatory owner MFA/AAL2 is not configurable.
  if p_section = 'security' then cleaned := cleaned - 'owner_mfa_required' - 'disable_mfa'; end if;
  select value into previous from private.platform_settings where section = p_section for update;
  if not found then raise exception 'Unknown settings section' using errcode = '22023'; end if;
  if previous = cleaned then return; end if;
  update private.platform_settings set value = cleaned, updated_by = auth.uid(), updated_at = now() where section = p_section;
  perform private.platform_log('settings.' || p_section || '_changed', 'settings', null, null,
    case when p_section in ('security','operations','payments') then 'warning' else 'notice' end, p_reason,
    jsonb_build_object('previous', previous, 'current', cleaned));
end$$;
revoke all on function public.platform_settings_read(), public.platform_settings_save(text,jsonb,text) from public, anon, service_role;
grant execute on function public.platform_settings_read(), public.platform_settings_save(text,jsonb,text) to authenticated;

-- Public, non-sensitive operational status for tenant pages (maintenance banner, registration gate).
create function public.platform_public_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'maintenance', coalesce((value->>'maintenance_mode')::boolean, false),
    'registrations', coalesce((value->>'registrations_enabled')::boolean, true),
    'message', left(coalesce(value->>'maintenance_message',''), 300))
  from private.platform_settings where section = 'operations'
$$;
revoke all on function public.platform_public_status() from public;
grant execute on function public.platform_public_status() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Business platform status, profile metadata and internal notes
-- ---------------------------------------------------------------------------
create table private.platform_business_status (
  organization_id uuid primary key references public.organizations(id),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','SUSPENDED','ARCHIVED')),
  reason text check (reason is null or length(reason) between 3 and 500),
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now()
);
create index platform_business_status_lookup on private.platform_business_status(status);
create table private.platform_business_profiles (
  organization_id uuid primary key references public.organizations(id),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  phone text check (phone is null or length(phone) <= 40),
  address text check (address is null or length(address) <= 300),
  timezone text check (timezone is null or length(timezone) <= 64),
  billing_email text check (billing_email is null or (length(billing_email) <= 254 and billing_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  billing_contact text check (billing_contact is null or length(billing_contact) <= 120),
  tax_id text check (tax_id is null or length(tax_id) <= 60),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create table private.platform_business_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  author_id uuid not null references auth.users(id),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index platform_business_notes_org on private.platform_business_notes(organization_id, created_at desc);
do $$ declare t text; begin
  foreach t in array array['platform_business_status','platform_business_profiles','platform_business_notes'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated, service_role', t);
  end loop;
end$$;

-- Tenant writes are blocked while a business is suspended/archived or the platform
-- is in maintenance. Read permissions (history, reports) remain available.
create function private.business_operational(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select status = 'ACTIVE' from private.platform_business_status where organization_id = p_org), true)
     and not coalesce((select (value->>'maintenance_mode')::boolean from private.platform_settings where section = 'operations'), false)
$$;
revoke all on function private.business_operational(uuid) from public, anon, service_role;
grant execute on function private.business_operational(uuid) to authenticated;

create or replace function public.has_permission(p_organization_id uuid, p_permission text)
returns boolean language sql stable security invoker set search_path = '' as $$
 select private.subscription_role_permission(p_organization_id,p_permission)
 and case p_permission when 'pos.sell' then private.entitled(p_organization_id,'pos')
 when 'catalog.write' then private.entitled(p_organization_id,'catalog')
 when 'inventory.write' then private.entitled(p_organization_id,'inventory') else true end
 and (p_permission in ('sales.read','reports.read') or private.business_operational(p_organization_id))
$$;

-- New registrations can be paused from the Control Center.
create function private.registration_gate() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce((select (value->>'registrations_enabled')::boolean from private.platform_settings where section = 'operations'), true) then
    raise exception 'New business registration is temporarily unavailable' using errcode = '42501';
  end if;
  return new;
end$$;
create trigger platform_registration_gate before insert on public.organizations
  for each row execute function private.registration_gate();
revoke all on function private.registration_gate() from public, anon, authenticated, service_role;

create function public.platform_set_business_status(p_org uuid, p_status text, p_reason text, p_confirm_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare org public.organizations; previous text;
begin
  perform private.platform_require('businesses.write');
  if p_status not in ('ACTIVE','SUSPENDED','ARCHIVED') then raise exception 'Invalid business status' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
  select * into org from public.organizations where id = p_org for update;
  if not found then raise exception 'Business not found' using errcode = '22023'; end if;
  if p_status in ('SUSPENDED','ARCHIVED') and (p_confirm_name is null or btrim(p_confirm_name) <> org.name) then
    raise exception 'Type the business name to confirm' using errcode = '22023'; end if;
  select status into previous from private.platform_business_status where organization_id = p_org;
  previous := coalesce(previous, 'ACTIVE');
  if previous = p_status then return; end if;
  insert into private.platform_business_status(organization_id, status, reason, changed_by, changed_at)
  values (p_org, p_status, btrim(p_reason), auth.uid(), now())
  on conflict (organization_id) do update set status = excluded.status, reason = excluded.reason, changed_by = excluded.changed_by, changed_at = excluded.changed_at;
  perform private.platform_log(case p_status when 'ACTIVE' then 'business.reactivated' when 'SUSPENDED' then 'business.suspended' else 'business.archived' end,
    'business', p_org, p_org, case when p_status = 'ACTIVE' then 'notice' else 'warning' end, p_reason,
    jsonb_build_object('previous', previous, 'current', p_status));
end$$;

create function public.platform_save_business_profile(p_org uuid, p_profile jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare previous jsonb;
begin
  perform private.platform_require('businesses.write');
  if jsonb_typeof(p_profile) is distinct from 'object' then raise exception 'Invalid profile' using errcode = '22023'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Business not found' using errcode = '22023'; end if;
  select to_jsonb(p) - 'organization_id' - 'updated_by' - 'updated_at' into previous from private.platform_business_profiles p where organization_id = p_org;
  insert into private.platform_business_profiles(organization_id, country, phone, address, timezone, billing_email, billing_contact, tax_id, updated_by, updated_at)
  values (p_org, nullif(upper(btrim(p_profile->>'country')),''), nullif(btrim(p_profile->>'phone'),''), nullif(btrim(p_profile->>'address'),''),
    nullif(btrim(p_profile->>'timezone'),''), nullif(lower(btrim(p_profile->>'billing_email')),''), nullif(btrim(p_profile->>'billing_contact'),''),
    nullif(btrim(p_profile->>'tax_id'),''), auth.uid(), now())
  on conflict (organization_id) do update set country = excluded.country, phone = excluded.phone, address = excluded.address,
    timezone = excluded.timezone, billing_email = excluded.billing_email, billing_contact = excluded.billing_contact,
    tax_id = excluded.tax_id, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.platform_log('business.metadata_changed', 'business', p_org, p_org, 'info', null,
    jsonb_build_object('previous', previous, 'current', p_profile));
end$$;

create function public.platform_add_business_note(p_org uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare note uuid;
begin
  perform private.platform_require('businesses.write');
  if p_body is null or length(btrim(p_body)) not between 1 and 2000 then raise exception 'Invalid note' using errcode = '22023'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Business not found' using errcode = '22023'; end if;
  insert into private.platform_business_notes(organization_id, author_id, body) values (p_org, auth.uid(), btrim(p_body)) returning id into note;
  perform private.platform_log('business.note_added', 'business', p_org, p_org, 'info', null, '{}'::jsonb);
  return note;
end$$;
revoke all on function public.platform_set_business_status(uuid,text,text,text), public.platform_save_business_profile(uuid,jsonb),
  public.platform_add_business_note(uuid,text) from public, anon, service_role;
grant execute on function public.platform_set_business_status(uuid,text,text,text), public.platform_save_business_profile(uuid,jsonb),
  public.platform_add_business_note(uuid,text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. User administration (Auth records are changed only through these RPCs)
-- ---------------------------------------------------------------------------
create table private.platform_user_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null check (status in ('ACTIVE','SUSPENDED')),
  reason text check (reason is null or length(reason) <= 500),
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now()
);
alter table private.platform_user_status enable row level security;
revoke all on private.platform_user_status from public, anon, authenticated, service_role;

create function private.assert_manageable_user(p_user uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then
    raise exception 'User not found' using errcode = '22023'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own account here' using errcode = '22023'; end if;
  if exists (select 1 from private.platform_owner where user_id = p_user and active)
     or exists (select 1 from private.platform_admin_roles where user_id = p_user and active) then
    raise exception 'Platform administrators are managed separately' using errcode = '42501'; end if;
end$$;
revoke all on function private.assert_manageable_user(uuid) from public, anon, authenticated, service_role;

create function public.platform_revoke_user_sessions(p_user uuid, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.platform_require('users.write');
  perform private.assert_manageable_user(p_user);
  begin
    delete from auth.sessions where user_id = p_user;
    get diagnostics n = row_count;
  exception when insufficient_privilege then
    raise exception 'The database role cannot revoke Auth sessions in this project' using errcode = '42501';
  end;
  perform private.platform_log('user.sessions_revoked', 'user', p_user, null, 'warning', p_reason, jsonb_build_object('sessions', n));
  return n;
end$$;

create function public.platform_set_user_status(p_user uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare previous text;
begin
  perform private.platform_require('users.write');
  perform private.assert_manageable_user(p_user);
  if p_status not in ('ACTIVE','SUSPENDED') then raise exception 'Invalid user status' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'A reason is required' using errcode = '22023'; end if;
  select status into previous from private.platform_user_status where user_id = p_user;
  previous := coalesce(previous, 'ACTIVE');
  if previous = p_status then return; end if;
  begin
    -- Supabase Auth refuses sign-in and token refresh while banned_until is in the future.
    update auth.users set banned_until = case when p_status = 'SUSPENDED' then now() + interval '100 years' else null end,
      updated_at = now() where id = p_user;
    if p_status = 'SUSPENDED' then delete from auth.sessions where user_id = p_user; end if;
  exception when insufficient_privilege then
    raise exception 'The database role cannot change Auth users in this project' using errcode = '42501';
  end;
  insert into private.platform_user_status(user_id, status, reason, changed_by) values (p_user, p_status, btrim(p_reason), auth.uid())
  on conflict (user_id) do update set status = excluded.status, reason = excluded.reason, changed_by = excluded.changed_by, changed_at = now();
  perform private.platform_log(case when p_status = 'SUSPENDED' then 'user.suspended' else 'user.reactivated' end, 'user', p_user, null,
    'warning', p_reason, jsonb_build_object('previous', previous, 'current', p_status));
end$$;

-- Recorded by the server action that asks Supabase Auth to send the recovery email.
create function public.platform_log_password_reset(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.platform_require('users.write');
  perform private.assert_manageable_user(p_user);
  perform private.platform_log('user.password_reset_sent', 'user', p_user, null, 'notice', null, '{}'::jsonb);
end$$;

-- Owner-only: email for a password reset request (never returns secrets).
create function public.platform_user_email(p_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.platform_require('users.write');
  return (select email from auth.users where id = p_user);
end$$;
revoke all on function public.platform_revoke_user_sessions(uuid,text), public.platform_set_user_status(uuid,text,text),
  public.platform_log_password_reset(uuid), public.platform_user_email(uuid) from public, anon, service_role;
grant execute on function public.platform_revoke_user_sessions(uuid,text), public.platform_set_user_status(uuid,text,text),
  public.platform_log_password_reset(uuid), public.platform_user_email(uuid) to authenticated;

-- Administrator role management (SUPER_ADMIN only; the owner cannot be demoted here).
create function public.platform_set_admin_role(p_user uuid, p_role text, p_active boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.subscription_admin() then raise exception 'Platform owner required' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('BILLING_ADMIN','SUPPORT_ADMIN','ANALYST','SECURITY_AUDITOR') then
    raise exception 'Choose a delegated administrator role' using errcode = '22023'; end if;
  if p_user = auth.uid() or exists (select 1 from private.platform_owner where user_id = p_user) then
    raise exception 'The platform owner role cannot be changed' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users where id = p_user and email_confirmed_at is not null) then
    raise exception 'A confirmed user is required' using errcode = '22023'; end if;
  insert into private.platform_admin_roles(user_id, role, active, granted_by, revoked_at)
  values (p_user, p_role, p_active, auth.uid(), case when p_active then null else now() end)
  on conflict (user_id) do update set role = excluded.role, active = excluded.active, granted_by = excluded.granted_by,
    granted_at = case when excluded.active then now() else private.platform_admin_roles.granted_at end, revoked_at = excluded.revoked_at;
  perform private.platform_log(case when p_active then 'admin.role_granted' else 'admin.role_revoked' end, 'admin', p_user, null,
    'critical', p_reason, jsonb_build_object('role', p_role));
end$$;
revoke all on function public.platform_set_admin_role(uuid,text,boolean,text) from public, anon, service_role;
grant execute on function public.platform_set_admin_role(uuid,text,boolean,text) to authenticated;

commit;
