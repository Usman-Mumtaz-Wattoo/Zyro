-- Paid-only public catalog. Preserve existing organizations and historical records.
begin;

alter table public.subscription_plans add column recommended boolean not null default false;
create unique index subscription_one_public_recommendation on public.subscription_plans ((true))
 where recommended and active and visibility='PUBLIC' and archived_at is null;
-- Keep historical plans visible only to their own business owners. Draft and
-- hidden plans must not leak through the authenticated table SELECT policy.
drop policy plan_read on public.subscription_plans;
create policy plan_read on public.subscription_plans for select to authenticated using (
 (active and visibility='PUBLIC' and archived_at is null and plan_type='PAID'
   and monthly_price_minor>0 and yearly_price_minor>0)
 or exists(select 1 from public.organization_subscriptions s where s.plan_id=id)
);

-- Existing businesses retain the access they had before subscription enrollment.
create table private.subscription_legacy_access (
  organization_id uuid primary key references public.organizations(id) on delete cascade
);
revoke all on private.subscription_legacy_access from public, anon, authenticated, service_role;
alter table private.subscription_legacy_access enable row level security;
insert into private.subscription_legacy_access(organization_id)
  select o.id from public.organizations o
  where not exists (select 1 from public.organization_subscriptions s where s.organization_id = o.id);

-- Keep historical Free subscriptions readable, but do not allow another Free plan
-- or a zero-priced paid plan to become available.
create function private.paid_catalog_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.active and new.visibility = 'PUBLIC' and new.archived_at is null and
      (new.plan_type <> 'PAID' or new.custom_pricing or new.monthly_price_minor is null or
       new.yearly_price_minor is null or new.monthly_price_minor <= 0 or new.yearly_price_minor <= 0) then
    raise exception 'Published plans must have positive monthly and yearly prices' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' and new.plan_type <> 'PAID' then
    raise exception 'New Free plans are unavailable' using errcode = '22023';
  end if;
  if new.monthly_price_minor = 0 or new.yearly_price_minor = 0 then
    raise exception 'Zero-priced plans are unavailable' using errcode = '22023';
  end if;
  if exists (select 1 from public.trial_configuration c where c.plan_id = new.id and c.enabled)
     and (new.code is distinct from 'starter' or new.plan_type <> 'PAID' or not new.active
       or new.visibility <> 'PUBLIC' or new.archived_at is not null) then
    raise exception 'The active trial plan must remain published Starter' using errcode = '22023';
  end if;
  return new;
end$$;
create trigger paid_catalog_guard before insert or update on public.subscription_plans
  for each row execute function private.paid_catalog_guard();
revoke all on function private.paid_catalog_guard() from public, anon, authenticated, service_role;

create function private.starter_trial_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.enabled and (new.plan_id is null or not exists (
    select 1 from public.subscription_plans p where p.id = new.plan_id and p.code = 'starter'
      and p.plan_type = 'PAID' and p.active and p.visibility = 'PUBLIC' and p.archived_at is null
  )) then
    raise exception 'Only a published Starter plan can offer a trial' using errcode = '22023';
  end if;
  return new;
end$$;
create trigger starter_trial_guard before insert or update on public.trial_configuration
  for each row execute function private.starter_trial_guard();
revoke all on function private.starter_trial_guard() from public, anon, authenticated, service_role;

-- Prevent the legacy owner RPC from assigning new Free subscriptions.
create function private.no_new_free_subscriptions() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.billing_interval = 'FREE' and (tg_op = 'INSERT' or old.billing_interval is distinct from 'FREE') then
    raise exception 'New Free subscriptions are unavailable' using errcode = '22023';
  end if;
  return new;
end$$;
create trigger no_new_free_subscriptions before insert or update on public.organization_subscriptions
  for each row execute function private.no_new_free_subscriptions();
revoke all on function private.no_new_free_subscriptions() from public, anon, authenticated, service_role;

-- The chosen package is an intent, not an entitlement. The existing secure
-- create_business transaction remains responsible for organization creation.
create or replace function private.start_trial(p_org uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.trial_configuration; begin
 select * into c from public.trial_configuration where singleton;
 if not found then raise exception 'Trial configuration is missing'; end if;
 if current_setting('zyro.onboard_plan',true) in ('professional','enterprise') then return; end if;
 if not c.enabled then return; end if;
 if not exists(select 1 from public.subscription_plans where id=c.plan_id and code='starter' and active and plan_type='PAID') then
  raise exception 'Starter trial requires configuration'; end if;
 insert into public.organization_subscriptions(organization_id,plan_id,status,trial_start,trial_end)
 values(p_org,c.plan_id,'TRIALING',now(),now()+make_interval(days=>c.duration_days))
 on conflict(organization_id) do nothing;
end$$;

create function public.create_business(p_name text,p_branch_name text,p_plan_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
 if p_plan_code not in ('starter','professional','enterprise') or p_plan_code is null then
  raise exception 'Select a published paid plan' using errcode='22023';
 end if;
 if not exists (select 1 from public.subscription_plans where code=p_plan_code and active
   and archived_at is null and visibility='PUBLIC' and plan_type='PAID') then
  raise exception 'The selected plan is unavailable' using errcode='22023';
 end if;
 perform set_config('zyro.onboard_plan',p_plan_code,true);
 result := public.create_business(p_name,p_branch_name);
 return result;
end$$;
revoke all on function public.create_business(text,text,text) from public,anon,service_role;
grant execute on function public.create_business(text,text,text) to authenticated;

create or replace function private.entitled(p_org uuid, p_feature text) returns boolean
 language plpgsql stable security definer set search_path = '' as $$
declare s public.organization_subscriptions; begin
 select * into s from public.organization_subscriptions where organization_id = p_org;
 if not found then return exists(select 1 from private.subscription_legacy_access where organization_id = p_org); end if;
 if not ((s.status = 'TRIALING' and s.trial_end > now())
   or (s.status = 'ACTIVE' and s.billing_interval = 'FREE')
   or (s.status = 'ACTIVE' and s.billing_interval in ('MONTHLY','YEARLY') and s.period_end > now())
   or (s.status = 'PAST_DUE' and s.grace_until is not null and s.grace_until > now())) then
  return false;
 end if;
 return exists(select 1 from public.plan_features where plan_id = s.plan_id and feature = p_feature and enabled);
end$$;

-- Paid invoice activation must not be mislabeled as a trial in the event log.
-- Preserve bootstrap's first owner and branch, while blocking other direct
-- writes on newly created businesses without an activated subscription.
create or replace function private.subscription_limit() returns trigger language plpgsql security definer set search_path='' as $$
declare s public.organization_subscriptions; f public.plan_features; used bigint; begin
 perform 1 from public.organizations where id=new.organization_id for update;
 update public.organization_subscriptions set updated_at=updated_at
 where organization_id=new.organization_id returning * into s;
 if not found then
  if exists(select 1 from private.subscription_legacy_access where organization_id=new.organization_id) then return new; end if;
  if tg_op='INSERT' and tg_table_name='organization_memberships' and to_jsonb(new)->>'role'='OWNER'
    and exists(select 1 from public.organizations where id=new.organization_id and created_by=(to_jsonb(new)->>'user_id')::uuid and (to_jsonb(new)->>'user_id')::uuid=auth.uid())
    and not exists(select 1 from public.organization_memberships where organization_id=new.organization_id) then return new; end if;
  if tg_op='INSERT' and tg_table_name='branches' and
    exists(select 1 from public.organizations where id=new.organization_id and created_by=auth.uid()) and
    not exists(select 1 from public.branches where organization_id=new.organization_id) then return new; end if;
  raise exception 'Activate a paid subscription before adding resources' using errcode='42501';
 end if;
 if tg_op='UPDATE' and (not new.active or old.active) then return new; end if;
 if tg_table_name='organization_memberships' and to_jsonb(new)->>'role'='OWNER' and tg_op='INSERT' then return new; end if;
 if not private.entitled(new.organization_id,tg_argv[0]) then raise exception 'Subscription does not permit this operation' using errcode='42501'; end if;
 select * into f from public.plan_features where plan_id=s.plan_id and feature=tg_argv[0];
 if f.limit_value is not null then
 execute format('select count(*) from public.%I where organization_id=$1 and active',tg_table_name) into used using new.organization_id;
 if used>=f.limit_value then raise exception 'Subscription limit reached' using errcode='42501'; end if;
 end if;
 return new;
end$$;

-- Paid invoice activation must not be mislabeled as a trial in the event log.
create or replace function private.subscription_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if tg_op = 'INSERT' then
  insert into public.subscription_events(organization_id,actor_id,event,status)
  values(new.organization_id,auth.uid(),case when new.status='TRIALING' then 'TRIAL_STARTED' else 'ACTIVATED' end,new.status);
 elsif old.status is distinct from new.status or old.plan_id is distinct from new.plan_id or old.period_end is distinct from new.period_end then
  insert into public.subscription_events(organization_id,actor_id,event,previous_status,status)
  values(new.organization_id,auth.uid(),case when old.plan_id<>new.plan_id then 'PLAN_CHANGED'
    when old.period_end is distinct from new.period_end then 'PERIOD_CHANGED' else new.status end,old.status,new.status);
 end if;
 return new;
end$$;

-- A business owner can request a real invoice for their own business. The
-- invoice grants nothing; the existing verified-payment processor alone can
-- activate it. Locking the organization serializes concurrent requests.
create function public.request_subscription_checkout(p_org uuid, p_plan uuid, p_interval text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare existing private.billing_invoices; result uuid; sub public.organization_subscriptions;
begin
 if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
  raise exception 'Business owner access required' using errcode='42501'; end if;
 if p_interval not in ('MONTHLY','YEARLY') or not exists (
   select 1 from public.subscription_plans p where p.id=p_plan and p.active and p.visibility='PUBLIC'
    and p.archived_at is null and p.plan_type='PAID'
    and private.plan_price(p_plan,p_interval)>0
 ) then raise exception 'Choose a published paid plan and billing period' using errcode='22023'; end if;
 perform 1 from public.organizations where id=p_org for update;
 if not found then raise exception 'Business not found' using errcode='22023'; end if;
 select * into sub from public.organization_subscriptions where organization_id=p_org;
 if sub.status='ACTIVE' and sub.period_end>now() then
  raise exception 'Contact ZYRO to change an active subscription' using errcode='22023'; end if;
 select * into existing from private.billing_invoices
 where organization_id=p_org and kind='ACTIVATION' and status in ('DRAFT','ISSUED','PARTIALLY_PAID','OVERDUE')
 order by created_at desc limit 1;
 if existing.id is not null then
  if existing.plan_id is distinct from p_plan or existing.billing_interval is distinct from p_interval then
    raise exception 'An invoice for a different plan is already open. Contact ZYRO to change it' using errcode='22023';
  end if;
  return existing.id;
 end if;
 result := private.create_subscription_invoice(p_org,'ACTIVATION',p_plan,p_interval,false,now());
 perform private.issue_invoice(result);
 return result;
end$$;

create function public.tenant_billing_invoices(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
  raise exception 'Business owner access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'number',number,'status',status,
  'plan_id',plan_id,'billing_interval',billing_interval,'currency',currency,'total_minor',total_minor,
  'amount_paid_minor',amount_paid_minor,'issue_date',issue_date,'paid_at',paid_at)
  order by created_at desc) from (select * from private.billing_invoices where organization_id=p_org
  and kind in ('ACTIVATION','RENEWAL') order by created_at desc limit 25) inv),'[]'::jsonb);
end$$;
revoke all on function public.request_subscription_checkout(uuid,uuid,text), public.tenant_billing_invoices(uuid) from public,anon,service_role;
grant execute on function public.request_subscription_checkout(uuid,uuid,text), public.tenant_billing_invoices(uuid) to authenticated;

create function public.tenant_cancel_subscription(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.organization_subscriptions;
begin
 if auth.uid() is null or private.current_org_role(p_org) is distinct from 'OWNER' then
  raise exception 'Business owner access required' using errcode='42501'; end if;
 select * into s from public.organization_subscriptions where organization_id=p_org for update;
 if not found then raise exception 'Subscription not found' using errcode='22023'; end if;
 if s.status='CANCELLED' then return; end if;
 if s.status not in ('TRIALING','ACTIVE','PAST_DUE','PAUSED') then
  raise exception 'This subscription cannot be cancelled here' using errcode='22023'; end if;
 update public.organization_subscriptions set status='CANCELLED', cancelled_at=now(),
  renewal_at=null, cancel_at_period_end=false, pending_plan_id=null, pending_interval=null, updated_at=now()
 where organization_id=p_org;
end$$;
revoke all on function public.tenant_cancel_subscription(uuid) from public,anon,service_role;
grant execute on function public.tenant_cancel_subscription(uuid) to authenticated;

-- Stable identifiers and initial approved amounts are data, not homepage constants.
insert into public.subscription_plans(name, code, description, plan_type, monthly_price_minor, yearly_price_minor, currency, active, visibility, display_order)
values
 ('Starter','starter','For small shops getting started with ZYRO.','PAID',249900,2499000,'PKR',true,'PUBLIC',10),
 ('Professional','professional','For growing businesses with multiple branches.','PAID',599900,5999000,'PKR',true,'PUBLIC',20),
 ('Enterprise','enterprise','For larger teams managing more locations.','PAID',1299900,12999000,'PKR',true,'PUBLIC',30)
on conflict (code) where code is not null do nothing;
update public.subscription_plans set recommended=true where code='professional' and active and archived_at is null;

-- One transaction covers all plan fields, feature limits and the homepage badge.
create function public.platform_save_paid_plan(p_id uuid, p_plan jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
 perform private.platform_require('plans.write');
 if p_plan->>'plan_type' is distinct from 'PAID' or coalesce((p_plan->>'custom_pricing')::boolean,false) then
  raise exception 'Paid plans require published prices' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('zyro_paid_plan_recommendation'));
 result := public.platform_save_plan(p_id,p_plan);
 if coalesce((p_plan->>'recommended')::boolean,false) then
  update public.subscription_plans set recommended=false where recommended and id<>result;
 end if;
 update public.subscription_plans set recommended=coalesce((p_plan->>'recommended')::boolean,false) where id=result;
 return result;
end$$;
revoke all on function public.platform_save_paid_plan(uuid,jsonb) from public,anon,service_role;
grant execute on function public.platform_save_paid_plan(uuid,jsonb) to authenticated;

create function public.platform_paid_plan_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(item.value || jsonb_build_object('recommended',p.recommended)
   order by item.ordinality),'[]'::jsonb)
 from jsonb_array_elements(public.platform_plan_catalog()) with ordinality as item(value,ordinality)
 join public.subscription_plans p on p.id=(item.value->>'id')::uuid
$$;
revoke all on function public.platform_paid_plan_catalog() from public,anon,service_role;
grant execute on function public.platform_paid_plan_catalog() to authenticated;

create function public.platform_paid_plan_metrics() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 perform private.platform_require('plans.read');
 return jsonb_build_object(
  'active_plans', (select count(*) from public.subscription_plans where active and archived_at is null and plan_type='PAID'),
  'subscribed', (select count(*) from public.organization_subscriptions where status in ('ACTIVE','PAST_DUE') and billing_interval in ('MONTHLY','YEARLY')),
  'trials', (select count(*) from public.organization_subscriptions where status='TRIALING' and trial_end>now()),
  'expired', (select count(*) from public.organization_subscriptions where status='EXPIRED'),
  'mrr_minor', (select coalesce(sum(private.subscription_mrr(s.status,s.billing_interval,s.price_minor)),0)
    from public.organization_subscriptions s join public.subscription_plans p on p.id=s.plan_id where p.currency='PKR'),
  'yearly_collected_minor', (select coalesce(sum(p.amount_minor-coalesce((select sum(r.amount_minor)
    from private.billing_refunds r where r.payment_id=p.id),0)),0)
    from private.billing_payments p join private.billing_invoices i on i.id=p.invoice_id
    where i.billing_interval='YEARLY' and i.kind in ('ACTIVATION','RENEWAL') and i.currency='PKR'
      and not i.test_mode and p.status in ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED')
      and p.succeeded_at>=date_trunc('year',now())),
  'most_popular', (select p.name from public.organization_subscriptions s
    join public.subscription_plans p on p.id=s.plan_id where s.status in ('ACTIVE','PAST_DUE')
    and s.billing_interval in ('MONTHLY','YEARLY') group by p.id,p.name order by count(*) desc,p.name limit 1)
 );
end$$;
revoke all on function public.platform_paid_plan_metrics() from public,anon,service_role;
grant execute on function public.platform_paid_plan_metrics() to authenticated;

-- Only capabilities enforced by the current POS are included in initial plans.
insert into public.plan_features(plan_id, feature, enabled, limit_value)
select p.id, v.feature, true, v.limit_value from public.subscription_plans p
join (values
 ('starter','pos',null::integer),('starter','catalog',null),('starter','inventory',null),('starter','branches',1),('starter','staff',3),('starter','products',null),
 ('professional','pos',null),('professional','catalog',null),('professional','inventory',null),('professional','purchasing',null),('professional','branches',5),('professional','staff',15),('professional','products',null),
 ('enterprise','pos',null),('enterprise','catalog',null),('enterprise','inventory',null),('enterprise','purchasing',null),('enterprise','branches',null),('enterprise','staff',null),('enterprise','products',null)
) as v(code, feature, limit_value) on p.code = v.code
on conflict (plan_id, feature) do nothing;

update public.trial_configuration c set plan_id = p.id, duration_days = 14, enabled = true, updated_at = now()
from public.subscription_plans p where c.singleton and p.code = 'starter' and p.active
  and c.plan_id is null and not c.enabled;

-- Explicitly select only published paid plans, with no tenant or billing records.
create function public.published_pricing() returns jsonb
language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id', p.id, 'code', p.code, 'name', p.name, 'description', p.description,
   'monthly_price_minor', p.monthly_price_minor, 'yearly_price_minor', p.yearly_price_minor,
   'currency', p.currency, 'recommended', p.recommended,
   'trial_days', case when c.enabled and c.plan_id = p.id then c.duration_days else null end,
   'features', coalesce((select jsonb_agg(jsonb_build_object('feature',f.feature,'limit',f.limit_value) order by f.feature)
       from public.plan_features f where f.plan_id = p.id and f.enabled and f.feature in
         ('pos','catalog','inventory','purchasing','branches','staff','products','monthly_invoices')), '[]'::jsonb)
 ) order by p.display_order,p.id), '[]'::jsonb)
 from public.subscription_plans p cross join public.trial_configuration c
 where p.active and p.archived_at is null and p.visibility = 'PUBLIC' and p.plan_type = 'PAID'
   and p.monthly_price_minor > 0 and p.yearly_price_minor > 0
$$;
revoke all on function public.published_pricing() from public, service_role;
grant execute on function public.published_pricing() to anon, authenticated;

commit;
