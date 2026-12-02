-- Lets the app lock a workspace whose business has no usable subscription. Additive, read-only.
-- 'open'     = legacy (grandfathered) business, active trial, free, paid period, or past-due grace
-- 'no_plan'  = new business that has not started a trial or paid yet
-- 'inactive' = a subscription exists but is expired, cancelled, paused, suspended or past its period
create function public.subscription_gate(p_org uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s public.organization_subscriptions;
begin
  if auth.uid() is null or private.current_org_role(p_org) is null then
    raise exception 'Business access required' using errcode = '42501'; end if;
  select * into s from public.organization_subscriptions where organization_id = p_org;
  if not found then
    return case when exists (select 1 from private.subscription_legacy_access where organization_id = p_org) then 'open' else 'no_plan' end;
  end if;
  if (s.status = 'TRIALING' and s.trial_end > now())
     or (s.status = 'ACTIVE' and s.billing_interval = 'FREE')
     or (s.status = 'ACTIVE' and s.billing_interval in ('MONTHLY','YEARLY') and s.period_end > now())
     or (s.status = 'PAST_DUE' and s.grace_until is not null and s.grace_until > now()) then
    return 'open'; end if;
  return 'inactive';
end$$;
revoke all on function public.subscription_gate(uuid) from public, anon, service_role;
grant execute on function public.subscription_gate(uuid) to authenticated;
