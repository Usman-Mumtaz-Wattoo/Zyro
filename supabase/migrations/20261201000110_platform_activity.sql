begin;

-- Audit platform configuration changes without granting tenant roles access.
create table private.platform_admin_events (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  event text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index platform_admin_events_date on private.platform_admin_events(created_at desc,id desc);
alter table private.platform_admin_events enable row level security;
revoke all on private.platform_admin_events from public,anon,authenticated,service_role;

create function private.audit_platform_plan() returns trigger language plpgsql
 security definer set search_path='' as $$
declare previous jsonb;
begin
 if tg_op='UPDATE' then
  previous:=jsonb_build_object('name',old.name,'type',old.plan_type,'monthly_minor',old.monthly_price_minor,
   'yearly_minor',old.yearly_price_minor,'currency',old.currency,'active',old.active,'display_order',old.display_order);
 end if;
 insert into private.platform_admin_events(actor_id,event,entity_id,details)
 values(auth.uid(),case when tg_op='INSERT' then 'plan.created' else 'plan.updated' end,new.id,
  jsonb_build_object('previous',previous,'current',jsonb_build_object('name',new.name,'type',new.plan_type,
    'monthly_minor',new.monthly_price_minor,'yearly_minor',new.yearly_price_minor,
    'currency',new.currency,'active',new.active,'display_order',new.display_order)));
 return new;
end$$;
create trigger platform_plan_audit after insert or update on public.subscription_plans
 for each row execute function private.audit_platform_plan();

create function private.audit_platform_feature() returns trigger language plpgsql
 security definer set search_path='' as $$
declare entry public.plan_features;
begin
 if tg_op='DELETE' then entry:=old; else entry:=new; end if;
 insert into private.platform_admin_events(actor_id,event,entity_id,details)
 values(auth.uid(),case when tg_op='INSERT' then 'plan.feature_added'
  when tg_op='UPDATE' then 'plan.feature_updated' else 'plan.feature_removed' end,
  entry.plan_id,jsonb_build_object('feature',entry.feature,'enabled',entry.enabled,'limit',entry.limit_value));
 if tg_op='DELETE' then return old; end if;
 return new;
end$$;
create trigger platform_feature_audit after insert or update or delete on public.plan_features
 for each row execute function private.audit_platform_feature();

create function private.audit_trial_configuration() returns trigger language plpgsql
 security definer set search_path='' as $$
begin
 if (old.duration_days,old.plan_id,old.enabled) is distinct from
    (new.duration_days,new.plan_id,new.enabled) then
  insert into private.platform_admin_events(actor_id,event,details)
  values(auth.uid(),'trial.configuration_changed',
   jsonb_build_object('previous',jsonb_build_object('days',old.duration_days,'plan_id',old.plan_id,'enabled',old.enabled),
    'current',jsonb_build_object('days',new.duration_days,'plan_id',new.plan_id,'enabled',new.enabled)));
 end if;
 return new;
end$$;
create trigger platform_trial_audit after update on public.trial_configuration
 for each row execute function private.audit_trial_configuration();

-- These indexes support bounded owner-wide activity pages rather than scanning tenant histories.
create index platform_tenant_audit_date on public.audit_logs(created_at desc,id desc);
create index platform_subscription_event_date on public.subscription_events(created_at desc,id desc);

create function public.platform_activity(
 p_search text default '',p_limit integer default 25,p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not private.subscription_admin() then
  raise exception 'Platform owner required' using errcode='42501';
 end if;
 if p_search is null or length(p_search)>100 or p_limit is null or p_limit not between 1 and 50
  or p_offset is null or p_offset not between 0 and 10000 then
  raise exception 'Invalid activity request' using errcode='22023';
 end if;
 with entries as (
  select 'platform'::text as source, e.id::text as event_id,e.event,e.actor_id,
   null::uuid as organization_id,e.entity_id::text as reference,e.created_at,e.details
   from private.platform_admin_events e
  union all
  select 'subscription',e.id::text,e.event,e.actor_id,e.organization_id,
   e.organization_id::text,e.created_at,null::jsonb from public.subscription_events e
  union all
  select 'workspace',e.id::text,e.action,e.actor_id,e.organization_id,
   e.entity_id::text,e.created_at,null::jsonb from public.audit_logs e
  union all
  select 'payment_report',r.id::text,'payment_report.recorded',r.recorded_by,r.organization_id,
   r.id::text,r.created_at,null::jsonb from private.platform_payment_reports r
  union all
  select 'payment_report',r.id::text,'payment_report.retracted',r.retracted_by,r.organization_id,
   r.id::text,r.retracted_at,null::jsonb from private.platform_payment_reports r where r.retracted_at is not null
 ), matching as (
  select e.*,o.name as organization_name from entries e
  left join public.organizations o on o.id=e.organization_id
  where btrim(p_search)='' or position(lower(btrim(p_search)) in lower(e.event))>0
   or position(lower(btrim(p_search)) in lower(coalesce(o.name,'')))>0
 ), page as (
  select * from matching order by created_at desc,source,event_id desc limit p_limit offset p_offset
 )
 select jsonb_build_object('total',(select count(*) from matching),
  'activities',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.source,p.event_id desc)
   from page p),'[]'::jsonb)) into result;
 return result;
end$$;

revoke all on function private.audit_platform_plan(),private.audit_platform_feature(),
 private.audit_trial_configuration() from public,anon,authenticated,service_role;
revoke all on function public.platform_activity(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.platform_activity(text,integer,integer) to authenticated;

commit;
