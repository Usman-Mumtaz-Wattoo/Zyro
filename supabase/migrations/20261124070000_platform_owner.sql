-- Platform identity is independent of organization and branch memberships.
create schema if not exists private;
create table private.platform_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email <> ''),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table private.platform_owner enable row level security;
revoke all on private.platform_owner from public, anon, authenticated, service_role;

-- A caller may learn only their own eligibility. No identity parameters or mutation.
create function public.zyro_owner_session()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('user_id', u.id, 'email', o.email,
    'mfa', coalesce(auth.jwt()->>'aal' = 'aal2', false) and exists (
      select 1 from auth.mfa_factors f where f.user_id=u.id and f.status='verified'
    ))
  from private.platform_owner o join auth.users u on u.id=o.user_id
  where o.active and u.id=auth.uid() and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous,false) and lower(btrim(u.email))=o.email
    -- A signed access token can outlive logout. Require its live Auth session.
    and exists (
      select 1 from auth.sessions s
      where s.id::text = auth.jwt()->>'session_id' and s.user_id=u.id
        and (s.not_after is null or s.not_after > now())
    )
$$;
revoke all on function public.zyro_owner_session() from public, anon, authenticated, service_role;
grant execute on function public.zyro_owner_session() to authenticated;
