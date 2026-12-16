-- New businesses start without a subscription. Existing subscriptions are untouched.
-- Only ZYRO's server can record a verified Safepay instrument session.
create table private.trial_card_verifications (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  customer_token text not null unique check (customer_token ~ '^cus_[A-Za-z0-9-]{8,100}$'),
  tracker text unique check (tracker ~ '^track_[A-Za-z0-9-]{8,100}$'),
  payment_method text check (payment_method ~ '^pm_[A-Za-z0-9-]{8,100}$'),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  check (verified_at is null or (tracker is not null and payment_method is not null))
);
alter table private.trial_card_verifications enable row level security;
revoke all on private.trial_card_verifications from public, anon, authenticated, service_role;

create or replace function private.onboard_trial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- The owner and first branch can still be created by the bootstrap transaction.
  -- The free trial clock starts only after card verification.
  return new;
end$$;

create or replace function public.tenant_start_trial(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Business owner access required' using errcode = '42501'; end if;
  perform 1 from public.organizations where id = p_org for update;
  if not found then raise exception 'Business not found' using errcode = '22023'; end if;
  if not coalesce((public.tenant_trial_eligibility(p_org)->>'eligible')::boolean, false) then
    raise exception 'This business is not eligible for a free trial' using errcode = '22023'; end if;
  if not exists (select 1 from private.trial_card_verifications where organization_id = p_org and verified_at is not null) then
    raise exception 'Verify a card with Safepay first' using errcode = '42501'; end if;
  perform private.start_trial(p_org);
  if not exists (select 1 from public.organization_subscriptions where organization_id = p_org) then
    raise exception 'The trial could not be started' using errcode = '22023'; end if;
end$$;

-- The secret is already configured for server-side billing ingestion. Owner scope is
-- independently checked; neither browser parameters nor an unsigned return can verify a card.
create function public.tenant_trial_card_session(p_org uuid, p_secret text, p_operation text,
  p_customer text default null, p_tracker text default null, p_previous_tracker text default null,
  p_payment_method text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare digest text; v private.trial_card_verifications;
begin
  select sha256_hex into digest from private.platform_secrets where name = 'billing_ingest';
  if digest is null or p_secret is null or length(p_secret) < 32
     or encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') <> digest
     or auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
    raise exception 'Trial card access denied' using errcode = '42501'; end if;
  perform 1 from public.organizations where id = p_org for update;
  if not found then raise exception 'Business not found' using errcode = '22023'; end if;
  select * into v from private.trial_card_verifications where organization_id = p_org;
  if p_operation = 'get' then return to_jsonb(v); end if;
  if v.verified_at is not null and p_operation = 'verify' and v.tracker = p_tracker then
    return to_jsonb(v); end if;
  if not coalesce((public.tenant_trial_eligibility(p_org)->>'eligible')::boolean, false) then
    raise exception 'Trial unavailable' using errcode = '22023'; end if;
  if p_operation = 'customer' then
    insert into private.trial_card_verifications(organization_id, customer_token)
    values(p_org, p_customer) on conflict (organization_id) do nothing;
  elsif p_operation = 'tracker' then
    if v.customer_token is distinct from p_customer or v.tracker is distinct from p_previous_tracker or v.verified_at is not null then
      raise exception 'Trial session changed' using errcode = '22023'; end if;
    update private.trial_card_verifications set tracker = p_tracker where organization_id = p_org;
  elsif p_operation = 'verify' then
    if v.customer_token is distinct from p_customer or v.tracker is distinct from p_tracker or p_tracker is null then
      raise exception 'Trial session changed' using errcode = '22023'; end if;
    update private.trial_card_verifications set verified_at = now(), payment_method = p_payment_method where organization_id = p_org;
    perform public.tenant_start_trial(p_org);
  else raise exception 'Invalid trial operation' using errcode = '22023'; end if;
  select * into v from private.trial_card_verifications where organization_id = p_org;
  return to_jsonb(v);
end$$;
revoke all on function public.tenant_trial_card_session(uuid,text,text,text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.tenant_trial_card_session(uuid,text,text,text,text,text,text) to authenticated;
