begin;

-- Reject unexpected legacy rows before replacing the original constraints.
do $$begin
 if exists(select 1 from public.organization_subscriptions where trial_start is null or trial_end is null or trial_end<=trial_start) then
  raise exception 'Existing subscription trial dates require review';
 end if;
 if exists(select 1 from public.organization_subscriptions where status in ('ACTIVE','PAST_DUE') and
  (period_start is null or period_end is null or period_end<=period_start)) then
  raise exception 'Existing paid subscription periods require review';
 end if;
end$$;

alter table public.subscription_plans add column plan_type text not null default 'PAID'
 constraint subscription_plans_type_check check(plan_type in ('FREE','PAID'));
alter table public.subscription_plans add constraint free_plan_prices_check
 check(plan_type<>'FREE' or (monthly_price_minor is not distinct from 0 and yearly_price_minor is not distinct from 0));

alter table public.organization_subscriptions drop constraint organization_subscriptions_billing_interval_check;
alter table public.organization_subscriptions add constraint subscription_interval_check
 check(billing_interval in ('FREE','MONTHLY','YEARLY'));
alter table public.organization_subscriptions alter column trial_start drop not null;
alter table public.organization_subscriptions alter column trial_end drop not null;
-- PostgreSQL generated the first table-level CHECK name for trial dates.
alter table public.organization_subscriptions drop constraint organization_subscriptions_check;
alter table public.organization_subscriptions add constraint subscription_trial_pair_check
 check((trial_start is null and trial_end is null) or
       (trial_start is not null and trial_end is not null and trial_end>trial_start));
-- The second table-level CHECK controls ACTIVE/PAST_DUE periods.
alter table public.organization_subscriptions drop constraint organization_subscriptions_check1;
alter table public.organization_subscriptions add constraint subscription_dates_by_interval_check check(
 (billing_interval='FREE' and status in ('ACTIVE','CANCELLED','SUSPENDED')
  and trial_start is null and trial_end is null and period_start is null and period_end is null and renewal_at is null)
 or (billing_interval in ('MONTHLY','YEARLY')
  and (status<>'TRIALING' or (trial_start is not null and trial_end is not null))
  and (status not in ('ACTIVE','PAST_DUE') or
       (period_start is not null and period_end is not null and period_end>period_start)))
);

-- A cross-table invariant cannot be expressed with CHECK constraints.
create function private.subscription_plan_compatibility() returns trigger language plpgsql
 security definer set search_path='' as $$
declare kind text; begin
 select plan_type into kind from public.subscription_plans where id=new.plan_id for share;
 if kind is null or (kind='FREE') <> (new.billing_interval='FREE') then
  raise exception 'Plan type and billing interval do not match' using errcode='23514';
 end if;
 return new;
end$$;
create trigger subscription_plan_compatibility before insert or update of plan_id,billing_interval
 on public.organization_subscriptions for each row execute function private.subscription_plan_compatibility();

create function private.plan_type_change_guard() returns trigger language plpgsql
 security definer set search_path='' as $$
begin
 if new.plan_type is distinct from old.plan_type and
   (exists(select 1 from public.organization_subscriptions where plan_id=old.id)
    or exists(select 1 from public.trial_configuration where plan_id=old.id)) then
  raise exception 'Assigned or configured trial plan type cannot change' using errcode='23514';
 end if;
 return new;
end$$;
create trigger plan_type_change_guard before update of plan_type on public.subscription_plans
 for each row execute function private.plan_type_change_guard();

create or replace function private.subscription_event() returns trigger language plpgsql
 security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  insert into public.subscription_events(organization_id,actor_id,event,status)
  values(new.organization_id,auth.uid(),case when new.billing_interval='FREE' then 'FREE_STARTED'
   when new.status='TRIALING' then 'TRIAL_STARTED' else 'ACTIVATED' end,new.status);
 elsif old.status is distinct from new.status or old.plan_id is distinct from new.plan_id
    or old.period_end is distinct from new.period_end then
  insert into public.subscription_events(organization_id,actor_id,event,previous_status,status)
  values(new.organization_id,auth.uid(),case when old.plan_id is distinct from new.plan_id then 'PLAN_CHANGED'
   when old.period_end is distinct from new.period_end then 'PERIOD_CHANGED'
   when new.billing_interval='FREE' and new.status='ACTIVE' then 'FREE_REACTIVATED'
   else new.status end,old.status,new.status);
 end if;
 return new;
end$$;

create or replace function private.entitled(p_org uuid,p_feature text) returns boolean
 language plpgsql stable security definer set search_path='' as $$
declare s public.organization_subscriptions; begin
 select * into s from public.organization_subscriptions where organization_id=p_org;
 if not found then return true; end if;
 if not ((s.status='TRIALING' and s.trial_end>now())
   or (s.status='ACTIVE' and s.billing_interval='FREE')
   or (s.status='ACTIVE' and s.billing_interval in ('MONTHLY','YEARLY') and s.period_end>now())) then
  return false;
 end if;
 return exists(select 1 from public.plan_features where plan_id=s.plan_id and feature=p_feature and enabled);
end$$;

create or replace function public.expire_subscriptions() returns integer language plpgsql
 security definer set search_path='' as $$
declare n integer; begin
 update public.organization_subscriptions set status='EXPIRED',updated_at=now()
 where (status='TRIALING' and trial_end<=now())
    or (billing_interval in ('MONTHLY','YEARLY') and status in ('ACTIVE','PAST_DUE') and period_end<=now());
 get diagnostics n=row_count; return n;
end$$;

-- Keep the existing plan RPC signature so existing callers keep working.
create or replace function public.save_subscription_plan(p_id uuid,p_name text,p_description text,p_monthly bigint,p_yearly bigint,p_currency text,p_active boolean,p_order integer,p_features jsonb)
 returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; item record; begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if jsonb_typeof(p_features) is distinct from 'object' then raise exception 'Invalid features'; end if;
 if p_id is null then
  insert into public.subscription_plans(name,description,monthly_price_minor,yearly_price_minor,currency,active,display_order)
  values(p_name,p_description,p_monthly,p_yearly,p_currency,p_active,p_order) returning id into result;
 else
  update public.subscription_plans set name=p_name,description=p_description,monthly_price_minor=p_monthly,
    yearly_price_minor=p_yearly,currency=p_currency,active=p_active,display_order=p_order,updated_at=now()
    where id=p_id returning id into result;
  if result is null then raise exception 'Plan not found'; end if;
 end if;
 delete from public.plan_features where plan_id=result;
 for item in select * from jsonb_each(p_features) loop
  insert into public.plan_features(plan_id,feature,enabled,limit_value)
  values(result,item.key,(item.value->>'enabled')::boolean,(item.value->>'limit')::integer);
 end loop;
 return result;
end$$;

-- The extended RPC validates type and saves the plan within one transaction.
create function public.save_subscription_plan(p_id uuid,p_name text,p_description text,p_monthly bigint,p_yearly bigint,p_currency text,p_active boolean,p_order integer,p_features jsonb,p_type text)
 returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if p_type not in ('FREE','PAID') or p_type is null then raise exception 'Invalid plan type'; end if;
 if p_type='FREE' and (p_monthly is distinct from 0 or p_yearly is distinct from 0) then
  raise exception 'Free plan prices must be zero'; end if;
 if p_id is not null and exists(select 1 from public.subscription_plans where id=p_id and plan_type<>p_type
   and (exists(select 1 from public.organization_subscriptions where plan_id=p_id)
    or exists(select 1 from public.trial_configuration where plan_id=p_id))) then
  raise exception 'Assigned or trial plan type cannot change'; end if;
 if p_id is null then
  result:=public.save_subscription_plan(null,p_name,p_description,p_monthly,p_yearly,p_currency,p_active,p_order,p_features);
  update public.subscription_plans set plan_type=p_type where id=result;
 else
  -- Change type and both prices atomically so the Free price CHECK remains valid.
  update public.subscription_plans set plan_type=p_type,monthly_price_minor=p_monthly,
    yearly_price_minor=p_yearly where id=p_id;
  result:=public.save_subscription_plan(p_id,p_name,p_description,p_monthly,p_yearly,p_currency,p_active,p_order,p_features);
 end if;
 return result;
end$$;

create or replace function public.configure_trial(p_days integer,p_plan uuid,p_enabled boolean)
 returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 if p_plan is not null and not exists(select 1 from public.subscription_plans where id=p_plan and plan_type='PAID' and (active or not p_enabled)) then
  raise exception 'Trial configuration requires a paid plan'; end if;
 if p_enabled and not exists(select 1 from public.subscription_plans where id=p_plan and active and plan_type='PAID') then
  raise exception 'Choose an active paid plan for trials'; end if;
 update public.trial_configuration set duration_days=p_days,plan_id=p_plan,enabled=p_enabled,updated_at=now() where singleton;
 if not found then raise exception 'Trial configuration is missing'; end if;
end$$;

create or replace function private.start_trial(p_org uuid) returns void language plpgsql security definer set search_path='' as $$
declare c public.trial_configuration; begin
 select * into c from public.trial_configuration where singleton;
 if not found then raise exception 'Trial configuration is missing'; end if;
 if not c.enabled then return; end if;
 if not exists(select 1 from public.subscription_plans where id=c.plan_id and active and plan_type='PAID') then
  raise exception 'Trial plan requires configuration'; end if;
 insert into public.organization_subscriptions(organization_id,plan_id,status,trial_start,trial_end)
 values(p_org,c.plan_id,'TRIALING',now(),now()+make_interval(days=>c.duration_days))
 on conflict(organization_id) do nothing;
end$$;

create function public.assign_free_subscription(p_org uuid,p_plan uuid) returns void language plpgsql
 security definer set search_path='' as $$
declare existing public.organization_subscriptions; begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 perform 1 from public.organizations where id=p_org for update;
 if not found then raise exception 'Business not found'; end if;
 if not exists(select 1 from public.subscription_plans where id=p_plan and plan_type='FREE' and active) then
  raise exception 'Choose an active Free plan'; end if;
 select * into existing from public.organization_subscriptions where organization_id=p_org for update;
 if found then
  if existing.plan_id=p_plan and existing.billing_interval='FREE' then return; end if;
  raise exception 'Business already has a different subscription';
 end if;
 insert into public.organization_subscriptions(organization_id,plan_id,status,billing_interval)
 values(p_org,p_plan,'ACTIVE','FREE');
end$$;

create function public.reactivate_free_subscription(p_org uuid) returns void language plpgsql
 security definer set search_path='' as $$
declare s public.organization_subscriptions; begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 select * into s from public.organization_subscriptions where organization_id=p_org for update;
 if not found or s.billing_interval<>'FREE' or
  not exists(select 1 from public.subscription_plans where id=s.plan_id and plan_type='FREE' and active) then
  raise exception 'Active Free plan assignment required'; end if;
 if s.status='ACTIVE' then return; end if;
 if s.status not in ('CANCELLED','SUSPENDED') then raise exception 'Invalid Free reactivation'; end if;
 update public.organization_subscriptions set status='ACTIVE',cancelled_at=null,updated_at=now()
 where organization_id=p_org;
end$$;

create or replace function public.transition_subscription(p_org uuid,p_status text) returns void
 language plpgsql security definer set search_path='' as $$
declare s public.organization_subscriptions; begin
 if not private.subscription_admin() then raise exception 'Platform owner required' using errcode='42501'; end if;
 select * into s from public.organization_subscriptions where organization_id=p_org for update;
 if not found then raise exception 'Subscription not found'; end if;
 if s.status=p_status then return; end if;
 if (s.billing_interval='FREE' and p_status not in ('CANCELLED','SUSPENDED'))
  or not private.subscription_transition_allowed(s.status,p_status,s.trial_end,s.period_end) then
  raise exception 'Invalid subscription transition'; end if;
 update public.organization_subscriptions set status=p_status,updated_at=now(),
  cancelled_at=case when p_status='CANCELLED' then now() else cancelled_at end where organization_id=p_org;
end$$;

revoke all on function private.subscription_plan_compatibility(),private.plan_type_change_guard() from public,anon,authenticated;
revoke all on function public.save_subscription_plan(uuid,text,text,bigint,bigint,text,boolean,integer,jsonb,text),
 public.assign_free_subscription(uuid,uuid),public.reactivate_free_subscription(uuid) from public,anon;
grant execute on function public.save_subscription_plan(uuid,text,text,bigint,bigint,text,boolean,integer,jsonb,text),
 public.assign_free_subscription(uuid,uuid),public.reactivate_free_subscription(uuid) to authenticated;
commit;
